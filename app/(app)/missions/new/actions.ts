"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { dateField, numField, withError } from "@/lib/forms";
import { promoteAccountIfClient } from "@/lib/crm";

const STATUSES = ["DRAFT", "OPEN", "ACTIVE", "ON_HOLD", "CLOSED"] as const;

export async function createMissionAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");
  const fail = (msg: string): never => redirect(withError("/missions/new", msg));

  const title = String(formData.get("title") ?? "").trim();
  const chosenAccountId = String(formData.get("accountId") ?? "") || null;
  const startDate = dateField(formData, "startDate");
  const endDate = dateField(formData, "endDate");
  const budget = numField(formData, "budget", 0);
  const status = String(formData.get("status") ?? "DRAFT");
  const managerId = String(formData.get("managerId") ?? "");
  const opportunityId = String(formData.get("opportunityId") ?? "") || null;

  if (!title) return fail("Le titre est obligatoire.");
  // Mission issue d'une opportunité : même compte que l'opportunité. Sinon, compte choisi.
  let accountId = chosenAccountId;
  if (opportunityId) {
    const opp = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
    if (!opp) return fail("Opportunité introuvable.");
    if (chosenAccountId && chosenAccountId !== opp.accountId) {
      return fail("Le compte choisi ne correspond pas à celui de l'opportunité liée.");
    }
    accountId = opp.accountId;
  }
  if (!accountId || !(await prisma.account.findUnique({ where: { id: accountId } }))) {
    return fail("Choisissez un compte ou une opportunité liée.");
  }
  if (!startDate) return fail("La date de début est obligatoire.");
  if (endDate === undefined) return fail("La date de fin n'est pas valide.");
  if (endDate && endDate < startDate) return fail("La date de fin doit être postérieure à la date de début.");
  if (budget === undefined) return fail("Le budget doit être un montant positif.");
  if (!(STATUSES as readonly string[]).includes(status)) return fail("Statut inconnu.");
  const manager = await prisma.user.findFirst({ where: { id: managerId, active: true, role: { in: ["ADMIN", "MANAGER"] } } });
  if (!manager) return fail("Choisissez un manager actif.");

  const mission = await prisma.$transaction(async (tx) => {
    const m = await tx.mission.create({
      data: {
        title,
        accountId: accountId as string,
        description: String(formData.get("description") ?? "") || null,
        status: status as (typeof STATUSES)[number],
        startDate,
        endDate,
        budget,
        managerId,
        opportunityId,
      },
    });
    await promoteAccountIfClient(tx, m.accountId); // une mission fait du compte un client
    return m;
  });

  redirect(`/missions/${mission.id}`);
}
