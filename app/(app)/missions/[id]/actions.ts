"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { dateField, numField, withError } from "@/lib/forms";
import { audit } from "@/lib/audit";
import { promoteAccountIfClient } from "@/lib/crm";
import { readMissionForm } from "@/lib/missions";

const STATUSES = ["DRAFT", "OPEN", "ACTIVE", "ON_HOLD", "CLOSED"] as const;

export async function updateMissionStatusAction(formData: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const missionId = String(formData.get("missionId"));
  const status = String(formData.get("status"));
  if (!(STATUSES as readonly string[]).includes(status)) redirect(withError(`/missions/${missionId}`, "Statut inconnu."));
  const before = await prisma.mission.findUnique({ where: { id: missionId } });
  if (!before) redirect("/missions");
  if (before.status === status) return;
  await prisma.$transaction(async (tx) => {
    await tx.mission.update({ where: { id: missionId }, data: { status: status as (typeof STATUSES)[number] } });
    await audit(user.id, "mission.status", { type: "Mission", id: missionId }, { status: { from: before.status, to: status } }, tx);
  });
  revalidatePath(`/missions/${missionId}`);
}

const asText = (v: unknown) =>
  v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(Number.isNaN(Number(v)) ? v : Number(v));

export async function updateMissionAction(fd: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const id = String(fd.get("missionId") ?? "");
  const before = await prisma.mission.findUnique({ where: { id } });
  if (!before) redirect("/missions");
  const fail = (m: string): never => redirect(withError(`/missions/${id}/edit`, m));

  const data = await readMissionForm(fd, before.managerId);
  if (typeof data === "string") return fail(data);
  const accountChanged = data.accountId !== before.accountId;
  if (accountChanged || data.opportunityId !== before.opportunityId) {
    // jours déjà déclarés : le client de la mission ne change plus (exports, validations)
    const declared = await prisma.activityEntry.count({ where: { staffing: { missionId: id } } });
    if (declared > 0) return fail("Des jours ont déjà été déclarés sur cette mission : son compte et son opportunité ne peuvent plus changer.");
  }

  const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const k of ["title", "accountId", "opportunityId", "description", "status", "startDate", "endDate", "budget", "managerId"] as const) {
    const a = asText(before[k]), b = asText(data[k]);
    if (a !== b) changes[k] = { from: a, to: b };
  }
  if (Object.keys(changes).length === 0) redirect(`/missions/${id}`);

  await prisma.$transaction(async (tx) => {
    await tx.mission.update({ where: { id }, data });
    // les contacts associés appartiennent à l'ancien compte
    if (accountChanged) await tx.missionContact.deleteMany({ where: { missionId: id } });
    await audit(user.id, "mission.update", { type: "Mission", id }, changes, tx);
    await promoteAccountIfClient(tx, data.accountId);
  });
  revalidatePath(`/missions/${id}`);
  redirect(`/missions/${id}?saved=1`);
}

export async function addStaffingAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");
  const missionId = String(formData.get("missionId"));
  const fail = (msg: string): never => redirect(withError(`/missions/${missionId}`, msg));

  const consultantId = String(formData.get("consultantId") ?? "");
  const startDate = dateField(formData, "startDate");
  const endDate = dateField(formData, "endDate");
  const allocation = numField(formData, "allocation", 1, 100);
  const dailyRate = numField(formData, "dailyRate", 0);

  const consultant = await prisma.consultant.findFirst({ where: { id: consultantId, active: true } });
  if (!consultant) return fail("Choisis un consultant actif.");
  if (!startDate) return fail("La date de début du staffing est obligatoire.");
  if (endDate === undefined) return fail("La date de fin n'est pas valide.");
  if (endDate && endDate < startDate) return fail("La date de fin doit être postérieure à la date de début.");
  if (allocation === undefined) return fail("L'allocation doit être comprise entre 1 et 100 %.");
  if (dailyRate === undefined) return fail("Le TJM doit être un montant positif.");

  await prisma.staffing.create({
    data: {
      missionId,
      consultantId,
      role: String(formData.get("role") ?? "").trim() || "Consultant",
      allocation: allocation ?? 100,
      startDate,
      endDate,
      dailyRate,
    },
  });
  revalidatePath(`/missions/${missionId}`);
}

export async function removeStaffingAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");
  const staffingId = String(formData.get("staffingId"));
  const missionId = String(formData.get("missionId"));

  const staffing = await prisma.staffing.findUnique({ where: { id: staffingId } });
  if (!staffing || staffing.missionId !== missionId) redirect(`/missions/${missionId}`);

  // Des jours déclarés sur ce staffing justifient l'affectation : on ne la retire pas, on la clôt.
  const logged = await prisma.activityEntry.count({ where: { staffingId } });
  if (logged > 0) {
    redirect(
      withError(
        `/missions/${missionId}`,
        `Impossible de retirer ce staffing : ${logged} jour(s) déclaré(s) dans les comptes rendus d'activité s'y rapportent. Renseigne plutôt une date de fin.`,
      ),
    );
  }

  await prisma.staffing.delete({ where: { id: staffingId } });
  revalidatePath(`/missions/${missionId}`);
}
