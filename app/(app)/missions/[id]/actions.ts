"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { dateField, numField, withError } from "@/lib/forms";

const dayStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const STATUSES = ["DRAFT", "OPEN", "ACTIVE", "ON_HOLD", "CLOSED"] as const;

export async function updateMissionStatusAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");
  const missionId = String(formData.get("missionId"));
  const status = String(formData.get("status"));
  if (!(STATUSES as readonly string[]).includes(status)) redirect(withError(`/missions/${missionId}`, "Statut inconnu."));
  await prisma.mission.update({
    where: { id: missionId },
    data: { status: status as (typeof STATUSES)[number] },
  });
  revalidatePath(`/missions/${missionId}`);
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
  if (!consultant) return fail("Choisissez un consultant actif.");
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

  // Des heures saisies sur la période justifient l'affectation : on ne la retire pas, on la clôt.
  const logged = await prisma.timesheetEntry.count({
    where: {
      missionId,
      timesheet: { consultantId: staffing.consultantId },
      date: { gte: dayStart(staffing.startDate), ...(staffing.endDate ? { lte: staffing.endDate } : {}) },
    },
  });
  if (logged > 0) {
    redirect(
      withError(
        `/missions/${missionId}`,
        `Impossible de retirer ce staffing : ${logged} saisie(s) de temps s'y rapportent. Renseignez plutôt une date de fin.`,
      ),
    );
  }

  await prisma.staffing.delete({ where: { id: staffingId } });
  revalidatePath(`/missions/${missionId}`);
}
