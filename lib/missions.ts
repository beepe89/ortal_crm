import "server-only";
import type { MissionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dateField, numField } from "@/lib/forms";
import { isIn } from "@/lib/crm";

export const MISSION_STATUS_LABELS: Record<MissionStatus, string> = {
  DRAFT: "Brouillon",
  OPEN: "Ouverte",
  ACTIVE: "Active",
  ON_HOLD: "En pause",
  CLOSED: "Clôturée",
};
export const MISSION_STATUSES = Object.keys(MISSION_STATUS_LABELS) as MissionStatus[];

export type MissionInput = {
  title: string;
  accountId: string;
  opportunityId: string | null;
  description: string | null;
  status: MissionStatus;
  startDate: Date;
  endDate: Date | null;
  budget: number | null;
  managerId: string;
};

/**
 * Lit et valide le formulaire de mission (création et édition). Une mission issue d'une opportunité
 * porte le compte de l'opportunité. `currentManagerId` : manager actuel, accepté même s'il n'est plus actif.
 */
export async function readMissionForm(fd: FormData, currentManagerId?: string): Promise<string | MissionInput> {
  const title = String(fd.get("title") ?? "").trim();
  const chosenAccountId = String(fd.get("accountId") ?? "") || null;
  const opportunityId = String(fd.get("opportunityId") ?? "") || null;
  const status = String(fd.get("status") ?? "DRAFT");
  const startDate = dateField(fd, "startDate");
  const endDate = dateField(fd, "endDate");
  const budget = numField(fd, "budget", 0);
  const managerId = String(fd.get("managerId") ?? "");

  if (!title) return "Le titre est obligatoire.";
  if (!startDate) return "La date de début est obligatoire.";
  if (endDate === undefined) return "La date de fin n'est pas valide.";
  if (endDate && endDate < startDate) return "La date de fin doit être postérieure à la date de début.";
  if (budget === undefined) return "Le budget doit être un montant positif.";
  if (!isIn(MISSION_STATUSES, status)) return "Statut inconnu.";
  if (
    managerId !== currentManagerId &&
    !(await prisma.user.findFirst({ where: { id: managerId, active: true, role: { in: ["ADMIN", "MANAGER"] } } }))
  ) {
    return "Choisis un manager actif.";
  }

  let accountId = chosenAccountId;
  if (opportunityId) {
    const opp = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
    if (!opp) return "Opportunité introuvable.";
    if (chosenAccountId && chosenAccountId !== opp.accountId) {
      return "Le compte choisi ne correspond pas à celui de l'opportunité liée.";
    }
    accountId = opp.accountId;
  }
  if (!accountId || !(await prisma.account.findUnique({ where: { id: accountId } }))) {
    return "Choisis un compte ou une opportunité liée.";
  }

  return {
    title,
    accountId,
    opportunityId,
    description: String(fd.get("description") ?? "").trim() || null,
    status,
    startDate,
    endDate,
    budget,
    managerId,
  };
}
