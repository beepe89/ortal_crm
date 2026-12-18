// Weekly digest (spec F5 step 9): every Monday, the ten best new or rising signals to ADMIN and COMMERCIAL.
import { prisma } from "@/lib/prisma";
import { appUrl, notify } from "@/lib/notify";
import { parisDay } from "@/lib/jobs/schedule";
import type { JobStats } from "@/lib/jobs/run";

/** ISO week label (2027-W03) of a day, for the dedup key. */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export async function runDigest(now: Date): Promise<JobStats> {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  // new (first seen this week) or rising (a new offer this week) signals still to handle
  const signals = await prisma.marketSignal.findMany({
    where: { status: { in: ["OPEN", "WATCHED"] }, lastSeenAt: { gte: since } },
    orderBy: [{ score: "desc" }, { lastSeenAt: "desc" }],
    take: 10,
    include: { _count: { select: { postings: true } } },
  });
  const stats = { signals: signals.length, sent: 0, duplicates: 0, failed: 0 };
  if (!signals.length) return stats;
  const week = isoWeek(parisDay(now));
  const recipients = await prisma.user.findMany({ where: { active: true, role: { in: ["ADMIN", "COMMERCIAL"] } } });
  const text = [
    "Les signaux de la semaine, par score :",
    "",
    ...signals.map((s) => `${s.score} · ${s.companyName}${s.firstSeenAt >= since ? " (nouveau)" : ""} — ${s.summary}\n   ${appUrl(`/signals?id=${s.id}`)}`),
    "",
    `Tous les signaux : ${appUrl("/signals")}`,
  ].join("\n");
  for (const u of recipients) {
    const r = await notify({
      userId: u.id, to: u.email, type: "signals.digest", dedupKey: `signals.digest:${u.id}:${week}`,
      payload: { week, signals: signals.map((s) => s.id) },
      message: { subject: `Veille SAP : ${signals.length} signal${signals.length > 1 ? "s" : ""} à regarder cette semaine`, text },
    });
    if (r === "sent") stats.sent += 1;
    else if (r === "duplicate") stats.duplicates += 1;
    else stats.failed += 1;
  }
  return stats;
}
