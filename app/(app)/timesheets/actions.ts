"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole, requireUser } from "@/lib/auth";
import { parseWeekStart } from "@/lib/weeks";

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
  const ts = await getOrCreateDraftTimesheet(consultant.id, weekStart);
  if (ts.status !== "DRAFT") return;

  const hours = Number(formData.get("hours"));
  const date = String(formData.get("date"));
  if (!date || Number.isNaN(hours) || hours <= 0) return;

  const missionId = String(formData.get("missionId") ?? "") || null;
  await prisma.timesheetEntry.create({
    data: {
      timesheetId: ts.id,
      date: new Date(date),
      hours,
      missionId,
      comment: String(formData.get("comment") ?? "") || null,
    },
  });
  revalidatePath(`/timesheets?week=${weekStart.toISOString().slice(0, 10)}`);
}

export async function deleteEntryAction(formData: FormData) {
  const { consultant } = await getOwnConsultant();
  const entryId = String(formData.get("entryId"));
  const week = String(formData.get("week"));

  const entry = await prisma.timesheetEntry.findUnique({
    where: { id: entryId },
    include: { timesheet: true },
  });
  if (!entry || entry.timesheet.consultantId !== consultant.id || entry.timesheet.status !== "DRAFT") return;

  await prisma.timesheetEntry.delete({ where: { id: entryId } });
  revalidatePath(`/timesheets?week=${week}`);
}

export async function submitTimesheetAction(formData: FormData) {
  const { consultant } = await getOwnConsultant();
  const weekStart = parseWeekStart(String(formData.get("week")));

  const ts = await prisma.timesheet.findUnique({
    where: { consultantId_weekStart: { consultantId: consultant.id, weekStart } },
    include: { entries: true },
  });
  if (!ts || ts.status !== "DRAFT" || ts.entries.length === 0) return;

  await prisma.timesheet.update({
    where: { id: ts.id },
    data: { status: "SUBMITTED", submittedAt: new Date() },
  });
  revalidatePath("/timesheets");
}

export async function approveTimesheetAction(formData: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const timesheetId = String(formData.get("timesheetId"));

  await prisma.timesheet.update({
    where: { id: timesheetId },
    data: { status: "APPROVED", approvedBy: user.id, approvedAt: new Date() },
  });
  revalidatePath("/timesheets");
}

export async function rejectTimesheetAction(formData: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const timesheetId = String(formData.get("timesheetId"));

  await prisma.timesheet.update({
    where: { id: timesheetId },
    data: { status: "REJECTED", approvedBy: user.id, approvedAt: new Date() },
  });
  revalidatePath("/timesheets");
}
