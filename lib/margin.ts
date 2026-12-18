// Rates, margin and fixed-price rules (spec F3). Pure rules first (tested without a database), then the
// loaders used by /finance, the mission page and the exports. Amounts are euros, excl. VAT, as numbers.
import type { BillingType, ContractType, MilestoneStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addDays, isoDate, isWorkingDay, monthOf, shiftMonth, toDay, workingDaysOfMonth } from "@/lib/calendar";

const n = (v: Prisma.Decimal | number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));
const round2 = (x: number) => Math.round(x * 100) / 100;

// ---------------------------------------------------------------------------- pure rules

/** Cost of one day: the freelance's rate on the staffing, or the employee's loaded daily cost. */
export function costRate(s: { consultantRate: Prisma.Decimal | number | null; consultant: { contractType: ContractType; dailyCost: Prisma.Decimal | number | null } }): number | null {
  return s.consultant.contractType === "FREELANCE" ? n(s.consultantRate) : n(s.consultant.dailyCost);
}

export type MissionForActivation = {
  billingType: BillingType;
  fixedAmount: Prisma.Decimal | number | null;
  staffings: { sellRate: Prisma.Decimal | number | null; consultantRate: Prisma.Decimal | number | null; consultant: { contractType: ContractType; dailyCost: Prisma.Decimal | number | null; user: { name: string } } }[];
  milestones: { amount: Prisma.Decimal | number; status: MilestoneStatus }[];
};

/** Why a mission cannot go ACTIVE (empty: it can). Spec F3: both rates, or cost rate + milestones = fixed amount. */
export function activationProblems(m: MissionForActivation): string[] {
  const out: string[] = [];
  for (const s of m.staffings) {
    const who = s.consultant.user.name;
    if (m.billingType === "TIME_AND_MATERIALS" && !n(s.sellRate)) out.push(`${who} : TJM client manquant.`);
    if (s.consultant.contractType === "FREELANCE" && !n(s.consultantRate)) out.push(`${who} : taux consultant manquant.`);
    if (s.consultant.contractType === "EMPLOYEE" && !n(s.consultant.dailyCost)) out.push(`${who} : coût journalier du salarié manquant (fiche profil).`);
  }
  if (m.billingType === "FIXED_PRICE") {
    const fixed = n(m.fixedAmount);
    const sum = round2(m.milestones.filter((x) => x.status !== "CANCELLED").reduce((t, x) => t + Number(x.amount), 0));
    if (!fixed) out.push("Forfait : montant forfaitaire manquant.");
    else if (sum !== round2(fixed)) out.push(`Forfait : la somme des jalons (${fmtEur(sum)}) doit égaler le montant forfaitaire (${fmtEur(fixed)}).`);
  }
  return out;
}

export const fmtEur = (x: number) => `${Math.round(x).toLocaleString("fr-FR").replace(/ /g, " ")} €`;

/** Revenue, cost and margin of declared days on one staffing. Fixed price: revenue comes from milestones, not days. */
export function staffingFigures(days: number, sellRate: number | null, cost: number | null, billingType: BillingType) {
  const revenue = billingType === "FIXED_PRICE" ? 0 : sellRate === null ? null : round2(days * sellRate);
  const c = cost === null ? null : round2(days * cost);
  const margin = revenue === null || c === null ? null : round2(revenue - c);
  return { revenue, cost: c, margin, marginPct: margin === null || !revenue ? null : margin / revenue };
}

/** Milestones due in [from, to) that count as revenue (PLANNED or INVOICED). */
export const milestonesDue = <T extends { dueDate: Date; status: MilestoneStatus; amount: Prisma.Decimal | number }>(ms: T[], from: Date, to: Date) =>
  ms.filter((m) => m.status !== "CANCELLED" && m.dueDate >= from && m.dueDate < to);

/** Forecast days of a staffing in a month: working days inside its period × allocation. */
export function forecastDays(s: { startDate: Date; endDate: Date | null; allocation: number }, month: Date): number {
  const days = workingDaysOfMonth(month).filter((d) => toDay(s.startDate) <= d && (s.endDate === null || toDay(s.endDate) >= d)).length;
  return Math.round(((days * s.allocation) / 100) * 2) / 2;
}

/** Employee idle days in a month: working days with no billable entry (validated), up to `until` included. */
export const idleDays = (month: Date, billableDates: Set<string>, until?: Date) =>
  workingDaysOfMonth(month).filter((d) => !billableDates.has(isoDate(d)) && (!until || d <= toDay(until))).length;

// ---------------------------------------------------------------------------- periods

export type Period = "month" | "quarter" | "year";
export function periodRange(kind: Period, anchor: Date): { from: Date; to: Date; label: string; previous: { from: Date; to: Date } } {
  const m = monthOf(anchor);
  const len = kind === "month" ? 1 : kind === "quarter" ? 3 : 12;
  const from = kind === "month" ? m : kind === "quarter" ? new Date(Date.UTC(m.getUTCFullYear(), Math.floor(m.getUTCMonth() / 3) * 3, 1)) : new Date(Date.UTC(m.getUTCFullYear(), 0, 1));
  const to = shiftMonth(from, len);
  const label =
    kind === "month"
      ? from.toLocaleDateString("fr-FR", { timeZone: "UTC", month: "long", year: "numeric" })
      : kind === "quarter"
        ? `T${Math.floor(from.getUTCMonth() / 3) + 1} ${from.getUTCFullYear()}`
        : String(from.getUTCFullYear());
  return { from, to, label: label.charAt(0).toUpperCase() + label.slice(1), previous: { from: shiftMonth(from, -len), to: from } };
}
const monthsIn = (from: Date, to: Date) => {
  const out: Date[] = [];
  for (let m = from; m < to; m = shiftMonth(m, 1)) out.push(m);
  return out;
};

// ---------------------------------------------------------------------------- loaders

export type FinanceRow = {
  key: string;
  staffingId: string | null;
  missionId: string;
  consultantName: string;
  contractType: ContractType | null;
  accountName: string;
  missionTitle: string;
  billingType: BillingType;
  days: number;
  sellRate: number | null;
  costRate: number | null;
  revenue: number | null;
  cost: number | null;
  margin: number | null;
  marginPct: number | null;
  /** "milestones": a fixed-price mission (revenue = milestones due, cost = its validated days). */
  kind: "staffing" | "milestones";
};

/**
 * Actuals of a period. Time and materials: one row per staffing with validated billable days.
 * Fixed price: one row per mission (revenue = milestones due in the period, cost = validated days × cost rate).
 */
export async function loadActuals(from: Date, to: Date, where: Prisma.MissionWhereInput = {}) {
  const entries = await prisma.activityEntry.findMany({
    where: { kind: "BILLABLE", date: { gte: from, lt: to }, report: { status: "VALIDATED" }, staffing: { mission: where } },
    select: { days: true, staffingId: true },
  });
  const daysBy = new Map<string, number>();
  for (const e of entries) daysBy.set(e.staffingId!, (daysBy.get(e.staffingId!) ?? 0) + Number(e.days));
  const staffings = await prisma.staffing.findMany({
    where: { id: { in: [...daysBy.keys()] } },
    include: { consultant: { include: { user: { select: { name: true } } } }, mission: { include: { account: { select: { name: true } } } } },
  });
  const rows: FinanceRow[] = [];
  for (const s of staffings.filter((x) => x.mission.billingType === "TIME_AND_MATERIALS")) {
    const days = daysBy.get(s.id) ?? 0;
    const cr = costRate(s);
    rows.push({
      key: s.id, staffingId: s.id, missionId: s.missionId, consultantName: s.consultant.user.name, contractType: s.consultant.contractType,
      accountName: s.mission.account.name, missionTitle: s.mission.title, billingType: "TIME_AND_MATERIALS",
      days, sellRate: n(s.sellRate), costRate: cr, ...staffingFigures(days, n(s.sellRate), cr, "TIME_AND_MATERIALS"), kind: "staffing",
    });
  }
  // fixed price: missions with days or milestones in the period
  const fixedIds = new Set(staffings.filter((x) => x.mission.billingType === "FIXED_PRICE").map((x) => x.missionId));
  const fixed = await prisma.mission.findMany({
    where: { ...where, billingType: "FIXED_PRICE", OR: [{ id: { in: [...fixedIds] } }, { milestones: { some: { dueDate: { gte: from, lt: to }, status: { not: "CANCELLED" } } } }] },
    include: { account: { select: { name: true } }, milestones: true },
  });
  for (const m of fixed) {
    const own = staffings.filter((x) => x.missionId === m.id);
    const days = own.reduce((t, x) => t + (daysBy.get(x.id) ?? 0), 0);
    const costs = own.map((x) => costRate(x));
    const cost = costs.some((c) => c === null) ? null : round2(own.reduce((t, x) => t + (daysBy.get(x.id) ?? 0) * costRate(x)!, 0));
    const revenue = round2(milestonesDue(m.milestones, from, to).reduce((t, x) => t + Number(x.amount), 0));
    const margin = cost === null ? null : round2(revenue - cost);
    rows.push({
      key: `fp-${m.id}`, staffingId: own.length === 1 ? own[0].id : null, missionId: m.id,
      consultantName: own.length ? own.map((x) => x.consultant.user.name).join(", ") : "Aucun jour validé",
      contractType: own.length === 1 ? own[0].consultant.contractType : null, accountName: m.account.name, missionTitle: m.title, billingType: "FIXED_PRICE",
      days, sellRate: null, costRate: own.length === 1 ? costs[0] : null, revenue, cost, margin, marginPct: margin === null || !revenue ? null : margin / revenue, kind: "milestones",
    });
  }
  rows.sort((a, b) => (b.margin ?? -Infinity) - (a.margin ?? -Infinity) || a.consultantName.localeCompare(b.consultantName, "fr"));
  return rows;
}

export function totals(rows: FinanceRow[]) {
  const sum = (k: "days" | "revenue" | "cost" | "margin") => round2(rows.reduce((t, r) => t + (r[k] ?? 0), 0));
  const revenue = sum("revenue");
  const margin = sum("margin");
  return { days: sum("days"), revenue, cost: sum("cost"), margin, marginPct: revenue ? margin / revenue : null, incomplete: rows.filter((r) => r.margin === null).length };
}

/** Employee idle cost over a period: per employee, idle days × daily cost (validated billable days count as busy). */
export async function loadIdle(from: Date, to: Date) {
  const employees = await prisma.consultant.findMany({
    where: { contractType: "EMPLOYEE", active: true },
    include: { user: { select: { name: true } } },
  });
  const out: { consultantId: string; name: string; days: number; cost: number | null }[] = [];
  for (const e of employees) {
    const billable = await prisma.activityEntry.findMany({
      where: { kind: "BILLABLE", date: { gte: from, lt: to }, report: { consultantId: e.id, status: "VALIDATED" } },
      select: { date: true },
    });
    const busy = new Set(billable.map((b) => isoDate(toDay(b.date))));
    // only months the employee already belonged to Ortal
    // months the employee already belonged to Ortal; the current month counts up to today
    const now = new Date();
    const days = monthsIn(from, to)
      .filter((m) => addDays(shiftMonth(m, 1), -1) >= toDay(e.createdAt) && m <= monthOf(now))
      .reduce((t, m) => t + idleDays(m, busy, m.getTime() === monthOf(now).getTime() ? now : undefined), 0);
    out.push({ consultantId: e.id, name: e.user.name, days, cost: n(e.dailyCost) === null ? null : round2(days * n(e.dailyCost)!) });
  }
  return out.filter((x) => x.days > 0);
}

/** Forecast of a month: active staffings × working days × allocation × rates, plus planned milestones. Never mixed with actuals. */
export async function loadForecast(month: Date) {
  const next = shiftMonth(month, 1);
  const staffings = await prisma.staffing.findMany({
    where: { mission: { status: "ACTIVE" }, startDate: { lt: next }, OR: [{ endDate: null }, { endDate: { gte: month } }] },
    include: { consultant: true, mission: { select: { billingType: true } } },
  });
  let revenue = 0;
  let cost = 0;
  for (const s of staffings) {
    const days = forecastDays(s, month);
    const f = staffingFigures(days, n(s.sellRate), costRate(s), s.mission.billingType);
    revenue += f.revenue ?? 0;
    cost += f.cost ?? 0;
  }
  const ms = await prisma.billingMilestone.findMany({ where: { dueDate: { gte: month, lt: next }, status: { not: "CANCELLED" }, mission: { status: "ACTIVE" } } });
  revenue += ms.reduce((t, x) => t + Number(x.amount), 0);
  return { revenue: round2(revenue), cost: round2(cost), margin: round2(revenue - cost) };
}

/** Eight bars: four past months (actuals), the current month and the next three (forecast). */
export async function loadMarginSeries(now: Date) {
  const current = monthOf(now);
  const out: { month: Date; margin: number; forecast: boolean }[] = [];
  for (let i = -5; i <= 2; i++) {
    const m = shiftMonth(current, i + 1);
    if (m < current) out.push({ month: m, margin: totals(await loadActuals(m, shiftMonth(m, 1))).margin, forecast: false });
    else out.push({ month: m, margin: (await loadForecast(m)).margin, forecast: true });
  }
  return out;
}

/** Mission page: figures to date (validated days; milestones due so far for a fixed price). */
export async function missionToDate(missionId: string, now: Date) {
  const mission = await prisma.mission.findUnique({ where: { id: missionId }, include: { milestones: true } });
  if (!mission) return null;
  const all = await loadActuals(new Date(0), addDays(toDay(now), 1), { id: missionId });
  const rows = all.filter((r) => r.kind === "staffing");
  const t = totals(all);
  const dueSoFar = round2(milestonesDue(mission.milestones, new Date(0), addDays(toDay(now), 1)).reduce((s, x) => s + Number(x.amount), 0));
  const revenue = mission.billingType === "FIXED_PRICE" ? dueSoFar : t.revenue;
  const margin = round2(revenue - t.cost);
  const fixed = n(mission.fixedAmount);
  return {
    rows, days: t.days, revenue, cost: t.cost, margin, marginPct: revenue ? margin / revenue : null, incomplete: t.incomplete,
    overBudget: mission.billingType === "FIXED_PRICE" && fixed !== null && t.cost > 0.8 * fixed,
    costShare: fixed ? t.cost / fixed : null,
  };
}

/** True when `d` is a working day (re-export used by callers building forecasts). */
export const working = isWorkingDay;
