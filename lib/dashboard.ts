// Data of /dashboard (WO-006). Every number comes from a query; nothing is hard-coded.
import type { OppStage, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { daysOfMonth, formatMonth, isWorkingDay, monthLabel, monthOf, shiftMonth, toDay, workingDaysOfMonth } from "@/lib/calendar";
import { needsReminder, parisDay, scheduleOf } from "@/lib/jobs/schedule";
import { docState, DOC_TYPE_LABELS } from "@/lib/compliance";
import { freeCapacity } from "@/lib/availability";
import { loadForecast } from "@/lib/margin";
import { incompleteRates } from "@/lib/activity";
import { listWhere, loadSignalList } from "@/lib/market/view";
import { loadBench, requirementsOf } from "@/lib/market/pipeline";
import { skillFitScore } from "@/lib/matching";
import { JobEnrichment } from "@/lib/llm/prompts/job-enrich";

const DAY = 86_400_000;
export const OPEN_STAGES: OppStage[] = ["LEAD", "QUALIFIED", "PROPOSAL", "NEGOTIATION"];
export { STAGE_LABELS } from "@/lib/crm";
import { STAGE_LABELS } from "@/lib/crm";
/** Probability used for the weighted pipeline when an opportunity has none. */
export const DEFAULT_PROBABILITY: Record<OppStage, number> = { LEAD: 10, QUALIFIED: 30, PROPOSAL: 50, NEGOTIATION: 75, WON: 100, LOST: 0 };
const shortDate = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "long" });

/** Working days left in the month after today (today excluded). */
export const workingDaysLeft = (today: Date) => daysOfMonth(monthOf(today)).filter((d) => d > toDay(today) && isWorkingDay(d)).length;

/** Reports of the month: who owes one (staffed and active), who submitted it, next automatic reminder. */
export async function reportsKpi(now: Date) {
  const today = parisDay(now);
  const month = monthOf(today);
  const next = shiftMonth(month, 1);
  const rows = await prisma.consultant.findMany({
    where: { active: true, user: { active: true }, staffings: { some: { startDate: { lt: next }, OR: [{ endDate: null }, { endDate: { gte: month } }] } } },
    include: { activityReports: { where: { month }, select: { status: true } }, user: { select: { name: true } } },
  });
  const submitted = rows.filter((c) => ["SUBMITTED", "VALIDATED"].includes(c.activityReports[0]?.status ?? "")).length;
  const missing = rows.filter((c) => needsReminder({ consultantId: c.id, active: true, staffings: [{ startDate: month, endDate: null }], reportStatus: (c.activityReports[0]?.status ?? null) as never }, month, { code: "m-5", offset: -5, escalation: false }));
  const nextReminder = scheduleOf(month).find((s) => s.date >= today && !s.kind.escalation) ?? null;
  return { month, owed: rows.length, submitted, missing: missing.map((c) => c.user.name), nextReminder };
}

export async function toValidateCount() {
  return prisma.activityReport.count({ where: { status: "SUBMITTED" } });
}

export async function forecastKpi(now: Date) {
  const f = await loadForecast(monthOf(now));
  return { ...f, pct: f.revenue ? f.margin / f.revenue : null };
}

export async function signalsKpi(now: Date) {
  const where = listWhere({ view: "inbox" }, now);
  const [open, strong] = await Promise.all([prisma.marketSignal.count({ where }), prisma.marketSignal.count({ where: { AND: [where, { score: { gte: 80 } }] } })]);
  return { open, strong };
}

export async function pipeline() {
  const opps = await prisma.opportunity.findMany({ where: { stage: { in: OPEN_STAGES } }, select: { stage: true, estimatedAmount: true, probability: true } });
  const stages = OPEN_STAGES.map((stage) => {
    const of = opps.filter((o) => o.stage === stage);
    const amount = of.reduce((t, o) => t + Number(o.estimatedAmount ?? 0), 0);
    const weighted = of.reduce((t, o) => t + (Number(o.estimatedAmount ?? 0) * (o.probability ?? DEFAULT_PROBABILITY[stage])) / 100, 0);
    return { stage, label: STAGE_LABELS[stage], count: of.length, amount, weighted };
  });
  return { stages, count: opps.length, amount: stages.reduce((t, s) => t + s.amount, 0), weighted: stages.reduce((t, s) => t + s.weighted, 0) };
}

export async function bestSignals(now: Date) {
  return (await loadSignalList({ view: "inbox" }, now)).slice(0, 3);
}

/** Free capacity per active consultant for the next two months. */
export async function upcomingAvailability(now: Date) {
  const months = [shiftMonth(monthOf(now), 1), shiftMonth(monthOf(now), 2)];
  const rows = await prisma.consultant.findMany({
    where: { active: true, user: { active: true } },
    include: { user: { select: { name: true } }, staffings: { select: { startDate: true, endDate: true, allocation: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return { months, rows: rows.map((c) => ({ id: c.id, name: c.user.name, free: months.map((m) => freeCapacity(c.staffings, m)) })) };
}

export type Todo = { key: string; kind: "reports" | "compliance" | "ending" | "rates"; urgency: number; title: string; sub: string; cta: string; href?: string; action?: "remind" };

/** "À traiter": at most six items, most urgent first. COMMERCIAL only gets the staffing ends (sales follow-up). */
export async function todos(now: Date, role: Role): Promise<Todo[]> {
  const today = parisDay(now);
  const out: Todo[] = [];
  const admin = role === "ADMIN";

  if (admin) {
    const r = await reportsKpi(now);
    if (r.missing.length) {
      out.push({
        key: "reports", kind: "reports", urgency: r.nextReminder && r.nextReminder.kind.offset > 0 ? 1 : 3,
        title: `${r.missing.length} consultant${r.missing.length > 1 ? "s" : ""} n'${r.missing.length > 1 ? "ont" : "a"} pas soumis leur CRA de ${monthLabel(r.month).split(" ")[0]}`,
        sub: r.nextReminder ? `Relance automatique prévue le ${shortDate(r.nextReminder.date)} à 7 h` : "Plus de relance automatique ce mois-ci",
        cta: "Relancer maintenant", action: "remind",
      });
    }
    // compliance: the document in force for each type, expired or expiring within 30 days
    const docs = await prisma.complianceDocument.findMany({
      where: { expiresAt: { not: null, lte: new Date(today.getTime() + 30 * DAY) }, supplier: { consultant: { active: true, contractType: "FREELANCE" } } },
      include: { supplier: { include: { consultant: { include: { user: { select: { name: true } } } }, documents: { select: { id: true, type: true, expiresAt: true } } } } },
    });
    for (const d of docs) {
      if (d.type !== "OTHER" && d.supplier.documents.some((o) => o.id !== d.id && o.type === d.type && o.expiresAt && d.expiresAt && o.expiresAt > d.expiresAt)) continue;
      const expired = docState(d, today) === "expired";
      out.push({
        key: `doc-${d.id}`, kind: "compliance", urgency: expired ? 0 : 4,
        title: `${DOC_TYPE_LABELS[d.type]} de ${d.supplier.consultant.user.name} ${expired ? "a expiré le" : "expire le"} ${shortDate(d.expiresAt!)}`,
        sub: d.type === "URSSAF_VIGILANCE" ? "Obligation de vigilance : à renouveler tous les 6 mois" : "Document de conformité à renouveler",
        cta: "Ouvrir la fiche", href: `/profiles/${d.supplier.consultantId}#conformite`,
      });
    }
    // staffings whose rates are incomplete (WO-005)
    const active = await prisma.staffing.findMany({
      where: { mission: { status: { in: ["ACTIVE", "OPEN"] } }, OR: [{ endDate: null }, { endDate: { gte: today } }] },
      include: { consultant: { include: { user: { select: { name: true } } } }, mission: { include: { account: { select: { name: true } } } } },
    });
    const incomplete = await incompleteRates(active.map((s) => s.id));
    for (const s of active.filter((x) => incomplete.has(x.id))) {
      out.push({
        key: `rates-${s.id}`, kind: "rates", urgency: 2,
        title: `Staffing aux taux incomplets : ${s.consultant.user.name} · ${s.mission.account.name}`,
        sub: "La marge de la mission ne peut pas être calculée", cta: "Compléter", href: `/missions/${s.missionId}`,
      });
    }
  }

  // staffings ending within 45 days with no follow-up, with the open signals that fit the consultant
  const horizon = new Date(today.getTime() + 45 * DAY);
  const ending = await prisma.staffing.findMany({
    where: { endDate: { gte: today, lte: horizon }, consultant: { active: true } },
    include: { consultant: { include: { user: { select: { name: true } }, staffings: { select: { id: true, endDate: true } } } }, mission: { include: { account: { select: { name: true } } } } },
    orderBy: { endDate: "asc" },
  });
  // a follow-up is any other staffing of the same consultant that goes on after this one ends
  const endingFree = ending.filter((s) => !s.consultant.staffings.some((o) => o.id !== s.id && (o.endDate === null || o.endDate > s.endDate!)));
  if (endingFree.length) {
    const [signals, catalog, aliases, bench] = await Promise.all([
      prisma.marketSignal.findMany({ where: listWhere({ view: "inbox" }, now), include: { postings: { where: { status: "ENRICHED" }, select: { enrichment: true } } } }),
      prisma.skill.findMany({ select: { id: true, name: true } }),
      prisma.skillAlias.findMany({ select: { alias: true, skillId: true } }),
      loadBench(),
    ]);
    const reqs = signals.map((sg) => requirementsOf(sg.postings.map((p) => JobEnrichment.safeParse(p.enrichment)).filter((r) => r.success).map((r) => r.data!), catalog, aliases).requirements);
    for (const s of endingFree) {
      const me = bench.find((b) => b.id === s.consultantId);
      const fits = me ? reqs.filter((r) => r.length && skillFitScore(r, me.levels) >= 50).length : 0;
      const days = Math.round((s.endDate!.getTime() - today.getTime()) / DAY);
      out.push({
        key: `end-${s.id}`, kind: "ending", urgency: days <= 15 ? 1 : 3,
        title: `${s.consultant.user.name} termine sa mission ${s.mission.account.name} le ${shortDate(s.endDate!)}`,
        sub: fits ? `${fits} signa${fits > 1 ? "ux" : "l"} IA correspond${fits > 1 ? "ent" : ""} à son profil` : "Aucun staffing prévu ensuite",
        cta: fits ? "Voir les signaux" : "Voir le profil", href: fits ? "/signals" : `/profiles/${s.consultantId}`,
      });
    }
  }
  return out.sort((a, b) => a.urgency - b.urgency).slice(0, 6);
}

/** Consultant dashboard (WO-006 §2): own report, days declared, next reminder, compliance, current staffing. */
export async function consultantHome(userId: string, now: Date) {
  const today = parisDay(now);
  const month = monthOf(today);
  const c = await prisma.consultant.findUnique({
    where: { userId },
    include: {
      activityReports: { where: { month }, include: { entries: { select: { days: true, kind: true } } } },
      staffings: { where: { startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gte: today } }] }, omit: { sellRate: true, consultantRate: true }, include: { mission: { select: { title: true, account: { select: { name: true } } } } }, orderBy: { startDate: "asc" } },
      supplier: { include: { documents: { select: { type: true, expiresAt: true } } } },
    },
  });
  if (!c) return null;
  const report = c.activityReports[0] ?? null;
  const declared = (report?.entries ?? []).reduce((t, e) => t + Number(e.days), 0);
  const nextReminder = scheduleOf(month).find((s) => s.date >= today && !s.kind.escalation && s.kind.offset < 0) ?? null;
  const docs = (c.supplier?.documents ?? []).map((d) => ({ type: d.type, label: DOC_TYPE_LABELS[d.type], state: docState(d, today), expiresAt: d.expiresAt }));
  return { consultant: c, month, report, declared, working: workingDaysOfMonth(month).length, nextReminder, docs, staffings: c.staffings, monthKey: formatMonth(month) };
}
