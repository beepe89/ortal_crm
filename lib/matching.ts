import { prisma } from "@/lib/prisma";
import { availableFrom, freeCapacity } from "@/lib/availability";

export type ProfileMatch = {
  consultantId: string;
  name: string;
  title: string;
  seniority: string;
  location: string | null;
  score: number; // 0..100
  coverage: number; // % des besoins en compétences couverts
  matchedSkills: { skill: string; category: string; required: number; actual: number }[];
  missingSkills: { skill: string; category: string; required: number }[];
  /** Free capacity (0..100) in the month the opportunity starts (this month when no start is set). */
  freeAtStart: number;
  /** First day with at least 50 % free, from the start (null: not within the staffings known). */
  availableFrom: Date | null;
  /** End of the current staffing load when the consultant is not free at start. */
  busyUntil: Date | null;
};

export type Requirement = { skillId: string; levelRequired: number; headcount: number };

/**
 * Score 0..100 of one consultant against skill requirements (same rule as the opportunity pre-matching):
 * a skill at the required level counts double, one level below counts once. Reused by F5 signal scoring.
 */
export function skillFitScore(requirements: Requirement[], levelBySkill: Map<string, number>): number {
  const total = requirements.reduce((sum, r) => sum + r.levelRequired * r.headcount, 0);
  if (total === 0) return 0;
  let score = 0;
  for (const r of requirements) {
    const actual = levelBySkill.get(r.skillId) ?? 0;
    if (actual >= r.levelRequired) score += r.levelRequired * r.headcount * 2;
    else if (actual === r.levelRequired - 1) score += r.levelRequired * r.headcount;
  }
  return Math.min(100, Math.round((score / (total * 2)) * 100));
}

/**
 * Pré-matching opportunités <-> profils :
 * score chaque consultant actif selon les compétences requises de l'opportunité.
 * +2 points par compétence couverte au niveau requis (pondéré), +1 si un niveau en dessous.
 */
export async function matchProfilesForOpportunity(opportunityId: string): Promise<ProfileMatch[]> {
  const opportunity = await prisma.opportunity.findUnique({
    where: { id: opportunityId },
    include: { requiredSkills: { include: { skill: true } } },
  });
  if (!opportunity) return [];

  const requirements = opportunity.requiredSkills;
  if (requirements.length === 0) return [];

  const consultants = await prisma.consultant.findMany({
    where: { active: true },
    include: {
      user: true,
      skills: { include: { skill: true } },
      staffings: { select: { startDate: true, endDate: true, allocation: true } },
    },
  });
  const today = new Date();
  const ref = opportunity.expectedStart && opportunity.expectedStart > today ? opportunity.expectedStart : today;
  const refMonth = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), 1));

  const totalWeight = requirements.reduce((sum, r) => sum + r.levelRequired * r.headcount, 0);

  const matches: ProfileMatch[] = consultants.map((c) => {
    const levelBySkill = new Map(c.skills.map((s) => [s.skillId, s.level]));
    const matchedSkills: ProfileMatch["matchedSkills"] = [];
    const missingSkills: ProfileMatch["missingSkills"] = [];
    let score = 0;

    for (const req of requirements) {
      const actual = levelBySkill.get(req.skillId) ?? 0;
      if (actual >= req.levelRequired) {
        matchedSkills.push({
          skill: req.skill.name,
          category: req.skill.category,
          required: req.levelRequired,
          actual,
        });
        score += req.levelRequired * req.headcount * 2;
      } else if (actual === req.levelRequired - 1) {
        matchedSkills.push({
          skill: req.skill.name,
          category: req.skill.category,
          required: req.levelRequired,
          actual,
        });
        score += req.levelRequired * req.headcount;
      } else {
        missingSkills.push({
          skill: req.skill.name,
          category: req.skill.category,
          required: req.levelRequired,
        });
      }
    }

    const coverage = totalWeight > 0 ? Math.min(100, Math.round((score / (totalWeight * 2)) * 100)) : 0;
    return {
      consultantId: c.id,
      name: c.user.name,
      title: c.title,
      seniority: c.seniority,
      location: c.location,
      score: Math.min(100, Math.round((score / (totalWeight * 2)) * 100)),
      coverage,
      matchedSkills,
      missingSkills,
      freeAtStart: freeCapacity(c.staffings, refMonth),
      availableFrom: availableFrom(c.staffings, ref),
      busyUntil: c.staffings
        .filter((st) => st.startDate <= ref && st.endDate && st.endDate >= ref)
        .map((st) => st.endDate!)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null,
    };
  });

  return matches.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
