// Activity report reminders (spec F2): M−5, M−2, M+1 to consultants, M+3 escalation to every ADMIN,
// and the rejection email. Idempotent through Notification.dedupKey.
import type { ActivityStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appUrl, notify } from "@/lib/notify";
import { formatMonth, monthLabel, monthOf, shiftMonth, workingDaysOfMonth } from "@/lib/calendar";
import { prefill } from "@/lib/activity";
import { docState } from "@/lib/compliance";
import { dueOn, needsReminder, parseOffsets, scheduleOf, type ReminderKind } from "@/lib/jobs/schedule";
import type { JobStats } from "@/lib/jobs/run";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Consultants with their staffings overlapping the month and the status of their report. */
async function candidates(month: Date) {
  const next = shiftMonth(month, 1);
  const rows = await prisma.consultant.findMany({
    include: {
      user: { select: { id: true, name: true, email: true, active: true } },
      staffings: {
        where: { startDate: { lt: next }, OR: [{ endDate: null }, { endDate: { gte: month } }] },
        include: { mission: { select: { title: true, account: { select: { name: true } } } } },
      },
      activityReports: { where: { month }, select: { status: true } },
    },
  });
  return rows.map((c) => ({
    consultantId: c.id,
    userId: c.user.id,
    name: c.user.name,
    email: c.user.email,
    active: c.active && c.user.active,
    staffings: c.staffings,
    reportStatus: (c.activityReports[0]?.status ?? null) as ActivityStatus | null,
  }));
}

function reminderText(kind: ReminderKind, month: Date, c: Awaited<ReturnType<typeof candidates>>[number]) {
  const label = monthLabel(month);
  const link = appUrl(`/activity/${formatMonth(month)}`);
  const working = workingDaysOfMonth(month).length;
  const lines = c.staffings.map((s) => `- ${s.mission.account.name} · ${s.mission.title} : ${s.allocation} %`);
  const ready = prefill(month, c.staffings.map((s) => ({ ...s, consultantId: c.consultantId })), []).entries.length > 0;
  if (kind.offset > 0) {
    return {
      subject: `Ton compte rendu de ${label} est en retard`,
      text: [`Bonjour ${c.name.split(" ")[0]},`, "", `Ton compte rendu d'activité de ${label} n'est pas encore soumis.${c.reportStatus === "REJECTED" ? " Il t'a été renvoyé : corrige-le puis soumets-le." : ""}`, "", link, "", "Ortal CRM"].join("\n"),
    };
  }
  return {
    subject: kind.offset <= -3 ? `Ton compte rendu de ${label} t'attend` : `Rappel : ton compte rendu de ${label}`,
    text: [
      `Bonjour ${c.name.split(" ")[0]},`,
      "",
      `${capital(label)} compte ${working} jours ouvrés.${kind.offset <= -3 ? " Tes missions du mois :" : ""}`,
      ...(kind.offset <= -3 ? lines : []),
      "",
      ready ? "Ton rapport pré-rempli t'attend : vérifie-le et soumets-le en deux clics." : "Saisis tes jours puis soumets ton rapport.",
      link,
      "",
      "Ortal CRM",
    ].join("\n"),
  };
}

/** Freelancers staffed on an active mission without a valid URSSAF vigilance certificate. */
async function vigilanceGaps(now: Date) {
  const rows = await prisma.consultant.findMany({
    where: { contractType: "FREELANCE", active: true, staffings: { some: { mission: { status: "ACTIVE" }, OR: [{ endDate: null }, { endDate: { gte: now } }] } } },
    include: { user: { select: { name: true } }, supplier: { include: { documents: { where: { type: "URSSAF_VIGILANCE" } } } } },
  });
  return rows.filter((c) => !(c.supplier?.documents ?? []).some((d) => docState(d, now) !== "expired"));
}

export async function runReminders(now: Date): Promise<JobStats> {
  const stats = { due: 0, sent: 0, duplicates: 0, failed: 0, escalations: 0 };
  const count = (r: "sent" | "duplicate" | "failed") => {
    if (r === "sent") stats.sent += 1;
    else if (r === "duplicate") stats.duplicates += 1;
    else stats.failed += 1;
  };
  for (const { month, kind } of dueOn(now, parseOffsets())) {
    stats.due += 1;
    const all = await candidates(month);
    const missing = all.filter((c) => needsReminder(c, month, kind));
    if (!kind.escalation) {
      for (const c of missing) {
        count(await notify({
          userId: c.userId, to: c.email, type: `activity.reminder.${kind.code}`,
          dedupKey: `activity.reminder.${kind.code}:${c.consultantId}:${formatMonth(month)}`,
          payload: { month: formatMonth(month) }, message: reminderText(kind, month, c),
        }));
      }
      continue;
    }
    // escalation: one email per ADMIN listing missing reports (and vigilance gaps)
    const admins = await prisma.user.findMany({ where: { role: "ADMIN", active: true } });
    const gaps = await vigilanceGaps(now);
    if (!missing.length && !gaps.length) continue;
    const text = [
      `Comptes rendus de ${monthLabel(month)} toujours manquants (${missing.length}) :`,
      ...missing.map((c) => `- ${c.name}${c.reportStatus ? ` (${c.reportStatus === "REJECTED" ? "renvoyé" : "brouillon"})` : " (pas commencé)"} : ${appUrl(`/activity/${formatMonth(month)}?consultant=${c.consultantId}`)}`),
      "",
      ...(gaps.length ? [`Freelances en mission sans attestation de vigilance URSSAF valide (${gaps.length}) :`, ...gaps.map((c) => `- ${c.user.name} : ${appUrl(`/profiles/${c.id}#conformite`)}`), ""] : []),
      `Vue du mois : ${appUrl(`/activity?month=${formatMonth(month)}`)}`,
    ].join("\n");
    for (const a of admins) {
      stats.escalations += 1;
      count(await notify({
        userId: a.id, to: a.email, type: `activity.escalation.${kind.code}`,
        dedupKey: `activity.escalation.${kind.code}:${a.id}:${formatMonth(month)}`,
        payload: { month: formatMonth(month), missing: missing.length, vigilanceGaps: gaps.length },
        message: { subject: `${missing.length} compte(s) rendu(s) de ${monthLabel(month)} manquant(s)`, text },
      }));
    }
  }
  return stats;
}

/** Dry run for the month view: each reminder of the month with its date, its state and its recipients now. */
export async function reminderPlan(month: Date, now: Date) {
  const all = await candidates(month);
  const sent = await prisma.notification.groupBy({
    by: ["type"],
    where: { dedupKey: { endsWith: `:${formatMonth(month)}` }, status: "SENT" },
    _count: true,
  });
  return scheduleOf(month).map(({ kind, date }) => ({
    code: kind.code,
    escalation: kind.escalation,
    date,
    past: date < now,
    recipients: all.filter((c) => needsReminder(c, month, kind)).length,
    sent: sent.filter((s) => s.type.endsWith(kind.code)).reduce((n, s) => n + s._count, 0),
  }));
}

/** Rejection email (from the reject action), carrying the reason. Each rejection is its own event. */
export async function notifyRejection(report: { id: string; month: Date; consultantId: string; rejectionReason: string | null }) {
  const c = await prisma.consultant.findUnique({ where: { id: report.consultantId }, include: { user: true } });
  if (!c || !c.user.active) return "failed" as const;
  return notify({
    userId: c.user.id, to: c.user.email, type: "activity.rejected",
    dedupKey: `activity.rejected:${c.id}:${formatMonth(report.month)}:${Date.now()}`,
    payload: { reportId: report.id, reason: report.rejectionReason },
    message: {
      subject: `Ton compte rendu de ${monthLabel(report.month)} t'est renvoyé`,
      text: [`Bonjour ${c.user.name.split(" ")[0]},`, "", `Ortal te renvoie ton compte rendu de ${monthLabel(report.month)} :`, `« ${report.rejectionReason ?? ""} »`, "", "Corrige-le puis soumets-le à nouveau :", appUrl(`/activity/${formatMonth(report.month)}`), "", "Ortal CRM"].join("\n"),
    },
  });
}

/**
 * "Relancer maintenant" (dashboard, WO-006): reminds now every consultant who still owes the report of the
 * current month, except those already reminded today (any reminder, automatic or manual).
 */
export async function remindNow(now: Date, actorId: string) {
  const { parisDay } = await import("@/lib/jobs/schedule");
  const day = parisDay(now);
  const month = monthOf(day);
  const kind = { code: "manual", offset: -2, escalation: false };
  const all = await candidates(month);
  const due = all.filter((c) => needsReminder(c, month, kind));
  const since = new Date(day.getTime() - 2 * 3_600_000); // Paris midnight is 22:00 or 23:00 UTC the day before
  const stats = { due: due.length, sent: 0, skipped: 0, failed: 0 };
  for (const c of due) {
    const today = day.toISOString().slice(0, 10);
    const already = await prisma.notification.count({ where: { userId: c.userId, type: { startsWith: "activity.reminder" }, createdAt: { gte: since } } });
    if (already > 0) {
      stats.skipped += 1;
      continue;
    }
    const r = await notify({
      userId: c.userId, to: c.email, type: "activity.reminder.manual",
      dedupKey: `activity.reminder.manual:${c.consultantId}:${formatMonth(month)}:${today}`,
      payload: { month: formatMonth(month), by: actorId }, message: reminderText(kind, month, c),
    });
    if (r === "sent") stats.sent += 1;
    else if (r === "duplicate") stats.skipped += 1;
    else stats.failed += 1;
  }
  return stats;
}
