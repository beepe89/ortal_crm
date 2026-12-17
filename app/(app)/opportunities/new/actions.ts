"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { dateField, numField, withError } from "@/lib/forms";
import { promoteAccountIfClient } from "@/lib/crm";

const STAGES = ["LEAD", "QUALIFIED", "PROPOSAL", "NEGOTIATION", "WON", "LOST"] as const;

export async function createOpportunityAction(formData: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const fail = (msg: string): never => redirect(withError("/opportunities/new", msg));

  const title = String(formData.get("title") ?? "").trim();
  const accountId = String(formData.get("accountId") ?? "");
  const stage = String(formData.get("stage") ?? "LEAD");
  const estimatedAmount = numField(formData, "estimatedAmount", 0);
  const probability = numField(formData, "probability", 0, 100);
  const expectedStart = dateField(formData, "expectedStart");
  const durationMonths = numField(formData, "durationMonths", 1, 120);
  const ownerId = String(formData.get("ownerId") ?? "") || user.id;

  if (!title) return fail("Le titre est obligatoire.");
  const account = await prisma.account.findFirst({ where: { id: accountId, status: { not: "INACTIVE" } } });
  if (!account) return fail("Choisissez un compte (prospect ou client).");
  if (!(STAGES as readonly string[]).includes(stage)) return fail("Étape inconnue.");
  if (estimatedAmount === undefined) return fail("Le montant doit être un nombre positif.");
  if (probability === undefined) return fail("La probabilité doit être comprise entre 0 et 100.");
  if (expectedStart === undefined) return fail("La date de démarrage n'est pas valide.");
  if (durationMonths === undefined) return fail("La durée doit être comprise entre 1 et 120 mois.");
  const owner = await prisma.user.findFirst({ where: { id: ownerId, active: true } });
  if (!owner) return fail("Choisissez un responsable actif.");

  const skills = await prisma.skill.findMany();
  const requiredSkills = skills
    .filter((s) => formData.get(`skill-${s.id}`) === "on")
    .map((s) => ({
      skillId: s.id,
      levelRequired: Math.min(5, Math.max(1, Math.round(Number(formData.get(`level-${s.id}`))) || 3)),
      headcount: Math.max(1, Math.round(Number(formData.get(`headcount-${s.id}`))) || 1),
    }));

  const opportunity = await prisma.$transaction(async (tx) => {
    const o = await tx.opportunity.create({
      data: {
        title,
        accountId,
        description: String(formData.get("description") ?? "") || null,
        stage: stage as (typeof STAGES)[number],
        estimatedAmount,
        probability: probability === null ? null : Math.round(probability),
        source: String(formData.get("source") ?? "") || null,
        expectedStart,
        durationMonths: durationMonths === null ? null : Math.round(durationMonths),
        ownerId,
        requiredSkills: { create: requiredSkills },
      },
    });
    await promoteAccountIfClient(tx, accountId); // une opportunité créée « gagnée » fait du compte un client
    return o;
  });

  redirect(`/opportunities/${opportunity.id}`);
}
