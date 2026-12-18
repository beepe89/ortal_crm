"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { formatMonth } from "@/lib/calendar";
import { canDo, NEXT_STATUS } from "@/lib/activity";
import { notifyRejection } from "@/lib/jobs/reminders";

const back = (month: string, error?: string): never =>
  redirect(`/activity?month=${month}${error ? `&error=${encodeURIComponent(error)}` : ""}`);

/** Charge le rapport et vérifie que l'action est permise pour son statut (ADMIN uniquement, D2). */
async function guard(fd: FormData, action: "validate" | "reject" | "reopen") {
  const user = await requireRole("ADMIN");
  const id = String(fd.get("reportId") ?? "");
  const report = await prisma.activityReport.findUnique({ where: { id } });
  if (!report) back(String(fd.get("month") ?? ""), "Compte rendu introuvable.");
  const month = formatMonth(report!.month);
  if (!canDo(action, report!.status, { role: user.role, isOwner: false })) {
    back(month, "Action impossible : le statut du compte rendu a changé.");
  }
  return { user, report: report!, month };
}

export async function validateReportAction(fd: FormData) {
  const { user, report, month } = await guard(fd, "validate");
  await prisma.$transaction(async (tx) => {
    // updateMany + filtre de statut : sans effet si le rapport a changé entre-temps
    await tx.activityReport.updateMany({
      where: { id: report.id, status: "SUBMITTED" },
      data: { status: NEXT_STATUS.validate, validatedById: user.id, validatedAt: new Date(), rejectionReason: null },
    });
    await audit(user.id, "activity.validate", { type: "ActivityReport", id: report.id }, { month }, tx);
  });
  revalidatePath("/activity");
  back(month);
}

export async function rejectReportAction(fd: FormData) {
  const { user, report, month } = await guard(fd, "reject");
  const reason = String(fd.get("reason") ?? "").trim();
  if (!reason) back(month, "Le motif du refus est obligatoire.");
  await prisma.$transaction(async (tx) => {
    await tx.activityReport.updateMany({
      where: { id: report.id, status: "SUBMITTED" },
      data: { status: NEXT_STATUS.reject, rejectionReason: reason, validatedById: null, validatedAt: null },
    });
    await audit(user.id, "activity.reject", { type: "ActivityReport", id: report.id }, { month, reason }, tx);
  });
  // F2: the consultant receives the reason by email (same channel and Notification log as reminders)
  await notifyRejection({ id: report.id, month: report.month, consultantId: report.consultantId, rejectionReason: reason });
  revalidatePath("/activity");
  back(month);
}

export async function reopenReportAction(fd: FormData) {
  const { user, report, month } = await guard(fd, "reopen");
  const reason = String(fd.get("reason") ?? "").trim();
  if (!reason) back(month, "Le motif de la réouverture est obligatoire.");
  await prisma.$transaction(async (tx) => {
    await tx.activityReport.updateMany({
      where: { id: report.id, status: "VALIDATED" },
      data: { status: NEXT_STATUS.reopen, validatedById: null, validatedAt: null },
    });
    await audit(user.id, "activity.reopen", { type: "ActivityReport", id: report.id }, {
      month, reason, validatedById: report.validatedById, validatedAt: report.validatedAt?.toISOString() ?? null,
    }, tx);
  });
  revalidatePath("/activity");
  back(month);
}

/** Valide d'un coup tous les rapports soumis du mois (F2 n'étant pas livré, aucun n'a d'avertissement). */
export async function bulkValidateAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const month = String(fd.get("month") ?? "");
  const ids = String(fd.get("reportIds") ?? "").split(",").filter(Boolean);
  if (ids.length === 0) back(month);
  await prisma.$transaction(async (tx) => {
    const submitted = await tx.activityReport.findMany({ where: { id: { in: ids }, status: "SUBMITTED" }, select: { id: true } });
    await tx.activityReport.updateMany({
      where: { id: { in: submitted.map((r) => r.id) }, status: "SUBMITTED" },
      data: { status: "VALIDATED", validatedById: user.id, validatedAt: new Date(), rejectionReason: null },
    });
    for (const r of submitted) {
      await audit(user.id, "activity.validate", { type: "ActivityReport", id: r.id }, { month, bulk: true }, tx);
    }
  });
  revalidatePath("/activity");
  back(month);
}
