"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withError } from "@/lib/forms";
import { prisma } from "@/lib/prisma";
import { requireRole, requireUser } from "@/lib/auth";
import { addDays, parseWeekStart } from "@/lib/weeks";

const EDITABLE = ["DRAFT", "REJECTED"];

async function getOwnConsultant() {
  const user = await requireUser();
  const consultant = await prisma.consultant.findUnique({ where: { userId: user.id } });
  if (!consultant) throw new Error("NO_CONSULTANT_PROFILE");
  return { user, consultant };
}

async function getOrCreateDraftTimesheet(consultantId: string, weekStart: Date) {
  return prisma.timesheet.upsert({
    where: { consultantId_weekStart: { consultantId, weekStart } },
    create: { consultantId, weekStart, status: "DRAFT" },
    update: {},
  });
}

export async function addEntryAction(formData: FormData) {
  const { consultant } = await getOwnConsultant();
  const weekStart = parseWeekStart(String(formData.get("week")));
  const week = weekStart.toISOString().slice(0, 10);
  const fail = (msg: string): never => redirect(withError(`/timesheets?week=${week}`, msg));

  const hours = Number(String(formData.get("hours") ?? "").replace(",", "."));
  const date = new Date(`${String(formData.get("date"))}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date < weekStart || date > addDays(weekStart, 6)) {
    return fail("Le jour choisi n'appartient pas à cette semaine.");
  }
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return fail("Le nombre d'heures doit être compris entre 0 et 24.");

  // Imputation sur une mission : uniquement si le consultant y est staffé à cette date.
  const missionId = String(formData.get("missionId") ?? "") || null;
  if (missionId) {
    const staffed = await prisma.staffing.findFirst({
      where: {
        missionId,
        consultantId: consultant.id,
        // comparaison à la journée : un staffing qui démarre ce jour-là (quelle que soit l'heure) couvre la date
        startDate: { lt: addDays(date, 1) },
        OR: [{ endDate: null }, { endDate: { gte: date } }],
      },
    });
    if (!staffed) return fail("Vous n'êtes pas staffé sur cette mission à cette date.");
  }

  const ts = await getOrCreateDraftTimesheet(consultant.id, weekStart);
  if (!EDITABLE.includes(ts.status)) return fail("Ce timesheet a été soumis : il n'est plus modifiable.");

  const sameDay = await prisma.timesheetEntry.aggregate({ where: { timesheetId: ts.id, date }, _sum: { hours: true } });
  if (Number(sameDay._sum.hours ?? 0) + hours > 24) return fail("Le total de la journée dépasserait 24 heures.");

  await prisma.timesheetEntry.create({
    data: {
      timesheetId: ts.id,
      date,
      hours,
      missionId,
      comment: String(formData.get("comment") ?? "").trim() || null,
    },
  });
  revalidatePath("/timesheets");
}

export async function deleteEntryAction(formData: FormData) {
  const { consultant } = await getOwnConsultant();
  const entryId = String(formData.get("entryId"));

  const entry = await prisma.timesheetEntry.findUnique({
    where: { id: entryId },
    include: { timesheet: true },
  });
  if (!entry || entry.timesheet.consultantId !== consultant.id || !EDITABLE.includes(entry.timesheet.status)) return;

  await prisma.timesheetEntry.delete({ where: { id: entryId } });
  revalidatePath("/timesheets");
}

export async function submitTimesheetAction(formData: FormData) {
  const { consultant } = await getOwnConsultant();
  const weekStart = parseWeekStart(String(formData.get("week")));

  const ts = await prisma.timesheet.findUnique({
    where: { consultantId_weekStart: { consultantId: consultant.id, weekStart } },
    include: { entries: true },
  });
  if (!ts || !EDITABLE.includes(ts.status) || ts.entries.length === 0) return;

  await prisma.timesheet.update({
    where: { id: ts.id },
    data: { status: "SUBMITTED", submittedAt: new Date(), approvedBy: null, approvedAt: null },
  });
  revalidatePath("/timesheets");
}

export async function approveTimesheetAction(formData: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const timesheetId = String(formData.get("timesheetId"));

  const own = await prisma.timesheet.findFirst({ where: { id: timesheetId, consultant: { userId: user.id } } });
  if (own) redirect(withError("/timesheets", "Vous ne pouvez pas valider votre propre timesheet."));
  // updateMany + filtre de statut : on ne valide/refuse qu'un timesheet soumis
  await prisma.timesheet.updateMany({
    where: { id: timesheetId, status: "SUBMITTED" },
    data: { status: "APPROVED", approvedBy: user.id, approvedAt: new Date() },
  });
  revalidatePath("/timesheets");
}

export async function rejectTimesheetAction(formData: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const timesheetId = String(formData.get("timesheetId"));

  const own = await prisma.timesheet.findFirst({ where: { id: timesheetId, consultant: { userId: user.id } } });
  if (own) redirect(withError("/timesheets", "Vous ne pouvez pas valider votre propre timesheet."));
  // updateMany + filtre de statut : on ne valide/refuse qu'un timesheet soumis
  await prisma.timesheet.updateMany({
    where: { id: timesheetId, status: "SUBMITTED" },
    data: { status: "REJECTED", approvedBy: user.id, approvedAt: new Date() },
  });
  revalidatePath("/timesheets");
}
