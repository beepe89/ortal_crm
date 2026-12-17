import { prisma } from "@/lib/prisma";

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
};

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
    },
  });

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
    };
  });

  return matches.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
