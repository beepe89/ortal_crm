"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { withError } from "@/lib/forms";
import { promoteAccountIfClient } from "@/lib/crm";
import { readOpportunityForm } from "@/lib/opportunities";

export async function createOpportunityAction(formData: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const data = await readOpportunityForm(formData, user.id);
  if (typeof data === "string") redirect(withError("/opportunities/new", data));
  if (!(await prisma.account.findFirst({ where: { id: data.accountId, status: { not: "INACTIVE" } } }))) {
    redirect(withError("/opportunities/new", "Ce compte est inactif : réactivez-le avant d'y créer une opportunité."));
  }

  const { requiredSkills, ...fields } = data;
  const opportunity = await prisma.$transaction(async (tx) => {
    const o = await tx.opportunity.create({ data: { ...fields, requiredSkills: { create: requiredSkills } } });
    await audit(user.id, "opportunity.create", { type: "Opportunity", id: o.id }, { title: o.title, stage: o.stage }, tx);
    await promoteAccountIfClient(tx, o.accountId); // une opportunité créée « gagnée » fait du compte un client
    return o;
  });

  redirect(`/opportunities/${opportunity.id}`);
}
