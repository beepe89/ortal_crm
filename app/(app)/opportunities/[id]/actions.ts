"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { withError } from "@/lib/forms";
import { STAGES, isIn, promoteAccountIfClient } from "@/lib/crm";
import { readOpportunityForm } from "@/lib/opportunities";

const EDITORS = ["ADMIN", "COMMERCIAL", "MANAGER"] as const;

export async function updateStageAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const id = String(fd.get("opportunityId") ?? "");
  const stage = String(fd.get("stage") ?? "");
  if (!isIn(STAGES, stage)) redirect(withError(`/opportunities/${id}`, "Étape inconnue."));
  const before = await prisma.opportunity.findUnique({ where: { id } });
  if (!before) redirect("/opportunities");
  if (before.stage === stage) return;
  await prisma.$transaction(async (tx) => {
    const o = await tx.opportunity.update({ where: { id }, data: { stage } });
    await audit(user.id, "opportunity.stage", { type: "Opportunity", id }, { from: before.stage, to: stage }, tx);
    await promoteAccountIfClient(tx, o.accountId); // gagnée => le compte devient client
  });
  revalidatePath(`/opportunities/${id}`);
}

const fmt = (v: unknown) =>
  v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(Number.isNaN(Number(v)) ? v : Number(v));

export async function updateOpportunityAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const id = String(fd.get("opportunityId") ?? "");
  const before = await prisma.opportunity.findUnique({
    where: { id },
    include: { requiredSkills: true, _count: { select: { missions: true } } },
  });
  if (!before) redirect("/opportunities");
  const fail = (m: string): never => redirect(withError(`/opportunities/${id}/edit`, m));

  const data = await readOpportunityForm(fd, before.ownerId, before.ownerId);
  if (typeof data === "string") return fail(data);
  const accountChanged = data.accountId !== before.accountId;
  // Les missions portent le compte de leur opportunité : on ne déplace pas une opportunité qui en a.
  if (accountChanged && before._count.missions > 0) {
    return fail("Cette opportunité a des missions : son compte ne peut plus être changé.");
  }

  const { requiredSkills, ...fields } = data;
  const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const k of ["title", "accountId", "description", "estimatedAmount", "probability", "source", "expectedStart", "durationMonths", "ownerId"] as const) {
    const a = fmt(before[k]), b = fmt(fields[k]);
    if (a !== b) changes[k] = { from: a, to: b };
  }
  const skillsKey = (l: { skillId: string; levelRequired: number; headcount: number }[]) =>
    l.map((s) => `${s.skillId}:${s.levelRequired}:${s.headcount}`).sort().join(",");
  const skillsChanged = skillsKey(before.requiredSkills) !== skillsKey(requiredSkills);

  await prisma.$transaction(async (tx) => {
    await tx.opportunity.update({ where: { id }, data: fields });
    if (skillsChanged) {
      await tx.opportunitySkill.deleteMany({ where: { opportunityId: id } });
      await tx.opportunitySkill.createMany({ data: requiredSkills.map((s) => ({ ...s, opportunityId: id })) });
    }
    // les contacts associés appartiennent à l'ancien compte
    if (accountChanged) await tx.opportunityContact.deleteMany({ where: { opportunityId: id } });
    if (Object.keys(changes).length || skillsChanged) {
      await audit(user.id, "opportunity.update", { type: "Opportunity", id },
        { ...changes, ...(skillsChanged ? { compétences: { from: null, to: "modifiées" } } : {}) }, tx);
    }
    if (before.stage !== fields.stage) {
      await audit(user.id, "opportunity.stage", { type: "Opportunity", id }, { from: before.stage, to: fields.stage }, tx);
    }
    await promoteAccountIfClient(tx, fields.accountId);
  });
  revalidatePath(`/opportunities/${id}`);
  redirect(`/opportunities/${id}?saved=1`);
}
