// Comptes rendus d'activité (CRA) mensuels en jours : règles, pré-remplissage, transitions, chargement.
// Les règles sont des fonctions pures (testées dans tests/activity.test.ts) ; les actions serveur
// les appliquent avant toute écriture.

import type { ActivityKind, ActivityStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addDays, daysOfMonth, isoDate, isWorkingDay, monthOf, toDay } from "@/lib/calendar";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type StaffingPeriod = {
  id: string;
  consultantId: string;
  startDate: Date;
  endDate: Date | null;
  allocation: number; // %
};

export type EntryInput = {
  date: Date;
  kind: ActivityKind;
  staffingId: string | null;
  days: number; // 0.5 ou 1
};

const fr = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC" });

// ---------------------------------------------------------------------------
// Règles (invariants de la spec F1)
// ---------------------------------------------------------------------------

/** Un staffing couvre-t-il ce jour ? Comparaison à la journée (les staffings anciens portent une heure). */
export function staffingCovers(s: Pick<StaffingPeriod, "startDate" | "endDate">, date: Date): boolean {
  const day = toDay(date);
  return toDay(s.startDate) <= day && (s.endDate === null || toDay(s.endDate) >= day);
}

/** Staffings actifs au moins un jour du mois. */
export function staffingsActiveInMonth<T extends StaffingPeriod>(staffings: T[], month: Date): T[] {
  const days = daysOfMonth(month);
  return staffings.filter((s) => days.some((d) => staffingCovers(s, d)));
}

export const isValidDays = (days: number) => days === 0.5 || days === 1;

/** La date appartient au mois du rapport. */
export function checkDateInMonth(month: Date, e: EntryInput): string | null {
  return isoDate(monthOf(e.date)) === isoDate(monthOf(month))
    ? null
    : `Le ${fr(e.date)} n'appartient pas au mois du rapport.`;
}

/** Une ligne facturable porte un staffing ; une ligne interne ou d'absence n'en porte pas. */
export function checkKindStaffing(e: EntryInput): string | null {
  if (e.kind === "BILLABLE" && !e.staffingId) return `Le ${fr(e.date)} : un jour facturable doit être rattaché à une mission.`;
  if (e.kind !== "BILLABLE" && e.staffingId) return `Le ${fr(e.date)} : seul un jour facturable se rattache à une mission.`;
  return null;
}

/** Le staffing appartient au consultant du rapport. */
export function checkStaffingOwner(consultantId: string, staffing: StaffingPeriod | undefined, e: EntryInput): string | null {
  if (!e.staffingId) return null;
  if (!staffing || staffing.consultantId !== consultantId) {
    return `Le ${fr(e.date)} : cette mission n'est pas un staffing de ce consultant.`;
  }
  return null;
}

/** La date tombe dans la période du staffing. */
export function checkDateInStaffing(staffing: StaffingPeriod | undefined, e: EntryInput): string | null {
  if (!e.staffingId || !staffing) return null;
  return staffingCovers(staffing, e.date)
    ? null
    : `Le ${fr(e.date)} est en dehors de la période du staffing (${fr(staffing.startDate)} → ${staffing.endDate ? fr(staffing.endDate) : "…"}).`;
}

/** Total des jours par date ≤ 1. Renvoie un message par date en dépassement. */
export function checkDayTotals(entries: EntryInput[]): string[] {
  const totals = new Map<string, number>();
  for (const e of entries) totals.set(isoDate(e.date), (totals.get(isoDate(e.date)) ?? 0) + e.days);
  return [...totals.entries()]
    .filter(([, t]) => t > 1)
    .map(([d, t]) => `Le ${fr(new Date(`${d}T00:00:00Z`))} : ${String(t).replace(".", ",")} jour déclaré, une journée ne peut pas dépasser 1 jour.`);
}

/** Toutes les règles d'un rapport ; renvoie la liste des erreurs (vide = valide). */
export function validateEntries(
  month: Date,
  consultantId: string,
  staffings: StaffingPeriod[],
  entries: EntryInput[],
): string[] {
  const byId = new Map(staffings.map((s) => [s.id, s]));
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (!isValidDays(e.days)) errors.push(`Le ${fr(e.date)} : seules les valeurs ½ et 1 jour sont possibles.`);
    // une seule ligne par (date, type, staffing)
    const key = `${isoDate(e.date)}|${e.kind}|${e.staffingId ?? ""}`;
    if (seen.has(key)) errors.push(`Le ${fr(e.date)} : ligne en double.`);
    seen.add(key);
    const s = e.staffingId ? byId.get(e.staffingId) : undefined;
    for (const err of [
      checkDateInMonth(month, e),
      checkKindStaffing(e),
      checkStaffingOwner(consultantId, s, e),
      checkDateInStaffing(s, e),
    ]) {
      if (err) errors.push(err);
    }
  }
  errors.push(...checkDayTotals(entries));
  return [...new Set(errors)];
}

// ---------------------------------------------------------------------------
// Pré-remplissage
// ---------------------------------------------------------------------------

export const roundHalfDay = (x: number) => Math.round(x * 2) / 2;

/**
 * « Remplir mes jours ouvrés » : sur chaque jour ouvré du mois, `allocation / 100` jour par staffing actif,
 * arrondi au demi-jour. Un jour déjà saisi n'est jamais modifié. Un jour où plusieurs staffings cumulent
 * plus de 100 % (ou dont les arrondis dépasseraient 1 jour) est laissé vide : à saisir à la main.
 */
export function prefill(
  month: Date,
  staffings: StaffingPeriod[],
  existing: EntryInput[],
): { entries: EntryInput[]; manualDates: Date[] } {
  const taken = new Set(existing.map((e) => isoDate(e.date)));
  const entries: EntryInput[] = [];
  const manualDates: Date[] = [];
  for (const day of daysOfMonth(month).filter(isWorkingDay)) {
    if (taken.has(isoDate(day))) continue;
    const active = staffings.filter((s) => staffingCovers(s, day));
    if (active.length === 0) continue;
    const totalAllocation = active.reduce((sum, s) => sum + s.allocation, 0);
    const proposed = active
      .map((s) => ({ s, days: roundHalfDay(s.allocation / 100) }))
      .filter((p) => p.days > 0);
    const totalDays = proposed.reduce((sum, p) => sum + p.days, 0);
    if (totalAllocation > 100 || totalDays > 1) {
      manualDates.push(day);
      continue;
    }
    for (const p of proposed) entries.push({ date: day, kind: "BILLABLE", staffingId: p.s.id, days: p.days });
  }
  return { entries, manualDates };
}

// ---------------------------------------------------------------------------
// Workflow et droits
// ---------------------------------------------------------------------------

export type ReportAction = "edit" | "submit" | "validate" | "reject" | "reopen";

export const EDITABLE_STATUSES: ActivityStatus[] = ["DRAFT", "REJECTED"];

/**
 * Qui peut faire quoi, selon le statut. `isOwner` : le rapport est celui de l'utilisateur.
 * Seul un ADMIN agit sur le rapport d'un autre (D2) ; COMMERCIAL n'a pas de rapport.
 */
export function canDo(action: ReportAction, status: ActivityStatus, actor: { role: Role; isOwner: boolean }): boolean {
  const admin = actor.role === "ADMIN";
  const ownerCanEdit = actor.isOwner && actor.role !== "COMMERCIAL";
  switch (action) {
    case "edit":
    case "submit":
      return EDITABLE_STATUSES.includes(status) && (ownerCanEdit || admin);
    case "validate":
    case "reject":
      return status === "SUBMITTED" && admin;
    case "reopen":
      return status === "VALIDATED" && admin;
  }
}

export const NEXT_STATUS: Record<Exclude<ReportAction, "edit">, ActivityStatus> = {
  submit: "SUBMITTED",
  validate: "VALIDATED",
  reject: "REJECTED",
  reopen: "DRAFT",
};

export const STATUS_LABELS: Record<ActivityStatus, string> = {
  DRAFT: "Brouillon",
  SUBMITTED: "Soumis",
  VALIDATED: "Validé",
  REJECTED: "Refusé",
};

export const KIND_LABELS: Record<ActivityKind, string> = {
  BILLABLE: "Facturable",
  INTERNAL: "Interne",
  ABSENCE: "Absence",
};

// ---------------------------------------------------------------------------
// Chargement
// ---------------------------------------------------------------------------

/** Staffings d'un consultant qui touchent le mois, avec mission et compte. */
export async function loadMonthStaffings(consultantId: string, month: Date) {
  const nextMonth = addDays(daysOfMonth(month).at(-1)!, 1);
  return prisma.staffing.findMany({
    where: {
      consultantId,
      startDate: { lt: nextMonth },
      OR: [{ endDate: null }, { endDate: { gte: month } }],
    },
    // rates never travel with the activity data (spec F3): C7 reads them through incompleteRates(), for ADMIN only
    omit: { sellRate: true, consultantRate: true },
    include: { mission: { select: { id: true, title: true, status: true, managerId: true, account: { select: { name: true } } } } },
    orderBy: [{ startDate: "asc" }],
  });
}

/** Staffings among `ids` whose rates are incomplete for their billing type (check C7, ADMIN only). */
export async function incompleteRates(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await prisma.staffing.findMany({
    where: { id: { in: ids } },
    select: { id: true, sellRate: true, consultantRate: true, mission: { select: { billingType: true } }, consultant: { select: { contractType: true, dailyCost: true } } },
  });
  return new Set(
    rows
      .filter((s) => (s.mission.billingType === "TIME_AND_MATERIALS" && s.sellRate === null) || (s.consultant.contractType === "FREELANCE" ? s.consultantRate === null : s.consultant.dailyCost === null))
      .map((s) => s.id),
  );
}

/** Rapport (éventuellement inexistant) d'un consultant pour un mois, avec ses lignes. */
export async function loadReport(consultantId: string, month: Date) {
  return prisma.activityReport.findUnique({
    where: { consultantId_month: { consultantId, month } },
    include: {
      entries: { orderBy: [{ date: "asc" }] },
      submittedBy: { select: { name: true } },
      validatedBy: { select: { name: true } },
    },
  });
}

/** Décimal Prisma ou nombre → nombre. */
export const num = (v: unknown) => Number(v);

/** Ligne de base → EntryInput. */
export const toEntryInput = (e: { date: Date; kind: ActivityKind; staffingId: string | null; days: unknown }): EntryInput => ({
  date: toDay(e.date),
  kind: e.kind,
  staffingId: e.staffingId,
  days: num(e.days),
});
