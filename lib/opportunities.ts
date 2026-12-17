import "server-only";
import type { OppStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dateField, numField } from "@/lib/forms";
import { STAGES, isIn } from "@/lib/crm";

export type OpportunityInput = {
  title: string;
  accountId: string;
  description: string | null;
  stage: OppStage;
  estimatedAmount: number | null;
  probability: number | null;
  source: string | null;
  expectedStart: Date | null;
  durationMonths: number | null;
  ownerId: string;
  requiredSkills: { skillId: string; levelRequired: number; headcount: number }[];
};

/**
 * Lit et valide le formulaire d'opportunité (création et édition).
 * `allowedOwnerId` : responsable actuel, accepté même s'il n'est plus actif.
 */
export async function readOpportunityForm(
  fd: FormData,
  fallbackOwnerId: string,
  allowedOwnerId?: string,
): Promise<string | OpportunityInput> {
  const title = String(fd.get("title") ?? "").trim();
  const accountId = String(fd.get("accountId") ?? "");
  const stage = String(fd.get("stage") ?? "LEAD");
  const estimatedAmount = numField(fd, "estimatedAmount", 0);
  const probability = numField(fd, "probability", 0, 100);
  const expectedStart = dateField(fd, "expectedStart");
  const durationMonths = numField(fd, "durationMonths", 1, 120);
  const ownerId = String(fd.get("ownerId") ?? "") || fallbackOwnerId;

  if (!title) return "Le titre est obligatoire.";
  if (!isIn(STAGES, stage)) return "Étape inconnue.";
  if (estimatedAmount === undefined) return "Le montant doit être un nombre positif.";
  if (probability === undefined) return "La probabilité doit être comprise entre 0 et 100.";
  if (expectedStart === undefined) return "La date de démarrage n'est pas valide.";
  if (durationMonths === undefined) return "La durée doit être comprise entre 1 et 120 mois.";
  const account = await prisma.account.findUnique({ where: { id: accountId } });
  if (!account) return "Choisissez un compte.";
  if (ownerId !== allowedOwnerId && !(await prisma.user.findFirst({ where: { id: ownerId, active: true } }))) {
    return "Choisissez un responsable actif.";
  }

  const skills = await prisma.skill.findMany({ select: { id: true } });
  const requiredSkills = skills
    .filter((s) => fd.get(`skill-${s.id}`) === "on")
    .map((s) => ({
      skillId: s.id,
      levelRequired: Math.min(5, Math.max(1, Math.round(Number(fd.get(`level-${s.id}`))) || 3)),
      headcount: Math.max(1, Math.round(Number(fd.get(`headcount-${s.id}`))) || 1),
    }));

  return {
    title,
    accountId,
    description: String(fd.get("description") ?? "").trim() || null,
    stage,
    estimatedAmount,
    probability: probability === null ? null : Math.round(probability),
    source: String(fd.get("source") ?? "").trim() || null,
    expectedStart,
    durationMonths: durationMonths === null ? null : Math.round(durationMonths),
    ownerId,
    requiredSkills,
  };
}
