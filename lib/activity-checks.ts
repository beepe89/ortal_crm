// Consistency checks of a monthly activity report (spec F2, C1–C7; C7 is shown to ADMIN only).
// Pure function: no database access, so it runs on save, on submit, in the month view and in jobs.
import { addDays, daysOfMonth, holidayName, isoDate, isWorkingDay, toDay } from "@/lib/calendar";

export type CheckEntry = { date: Date; kind: "BILLABLE" | "INTERNAL" | "ABSENCE"; staffingId: string | null; days: number };
export type CheckStaffing = {
  id: string;
  consultantId: string;
  startDate: Date;
  endDate: Date | null;
  allocation: number;
  missionStatus: string;
  missionTitle: string;
  /** Rates incomplete for the billing type (C7). Only known when the viewer is ADMIN. */
  ratesIncomplete?: boolean;
};
export type FindingCode = "C1" | "C2" | "C3" | "C4" | "C5" | "C6" | "C7";
export type Finding = { code: FindingCode; severity: "block" | "warning"; message: string; dates: string[]; adminOnly?: true };

export type Calendar = { isWorkingDay: (d: Date) => boolean; holidayName: (d: Date) => string | null };
export const frenchCalendar: Calendar = { isWorkingDay, holidayName };

const covers = (s: Pick<CheckStaffing, "startDate" | "endDate">, d: Date) =>
  toDay(s.startDate) <= toDay(d) && (s.endDate === null || toDay(s.endDate) >= toDay(d));
const dayNum = (iso: string) => Number(iso.slice(8));
const fmt = (n: number) => String(n).replace(".", ",");
const list = (isos: string[]) => {
  const days = [...new Set(isos)].sort().map(dayNum);
  return days.length > 6 ? `${days.slice(0, 6).join(", ")}…` : days.join(", ");
};

export function checkReport(
  report: { month: Date; consultantId: string; entries: CheckEntry[]; comment?: string | null },
  staffings: CheckStaffing[],
  calendar: Calendar = frenchCalendar,
): Finding[] {
  const out: Finding[] = [];
  const byId = new Map(staffings.map((s) => [s.id, s]));
  const monthDays = daysOfMonth(report.month);
  const billable = report.entries.filter((e) => e.kind === "BILLABLE");

  // C1 — more than 1 day declared on a date
  const totals = new Map<string, number>();
  for (const e of report.entries) totals.set(isoDate(toDay(e.date)), (totals.get(isoDate(toDay(e.date))) ?? 0) + e.days);
  const over = [...totals.entries()].filter(([, t]) => t > 1).map(([d]) => d);
  if (over.length) {
    out.push({ code: "C1", severity: "block", dates: over, message: `Plus d'une journée déclarée le ${list(over)} : corrige ces jours pour pouvoir soumettre.` });
  }

  // C2 — billable entry outside its staffing period, or on another consultant's staffing
  const c2 = billable.filter((e) => {
    const s = e.staffingId ? byId.get(e.staffingId) : undefined;
    return !s || s.consultantId !== report.consultantId || !covers(s, e.date);
  });
  if (c2.length) {
    const dates = c2.map((e) => isoDate(toDay(e.date)));
    out.push({ code: "C2", severity: "block", dates, message: `Jour facturable hors de la période du staffing le ${list(dates)}.` });
  }

  // C3 — billable entry on a weekend or public holiday: blocking without a comment, a warning with one
  const off = billable.filter((e) => !calendar.isWorkingDay(toDay(e.date)));
  if (off.length) {
    const dates = off.map((e) => isoDate(toDay(e.date)));
    const commented = !!report.comment?.trim();
    out.push({
      code: "C3",
      severity: commented ? "warning" : "block",
      dates,
      message: commented
        ? `Jour facturé un week-end ou un férié le ${list(dates)} (expliqué en commentaire).`
        : `Jour facturé un week-end ou un férié le ${list(dates)} : explique-le dans le commentaire pour pouvoir soumettre.`,
    });
  }

  for (const s of staffings.filter((x) => x.consultantId === report.consultantId)) {
    const covered = monthDays.filter((d) => covers(s, d) && calendar.isWorkingDay(d));
    const declared = billable.filter((e) => e.staffingId === s.id).reduce((t, e) => t + e.days, 0);

    // C4 — billable days above working days × allocation, by more than 1 day
    const expected = (covered.length * s.allocation) / 100;
    if (declared > expected + 1) {
      out.push({
        code: "C4", severity: "warning", dates: [],
        message: `${fmt(declared)} jours facturés sur « ${s.missionTitle} » pour ${fmt(expected)} attendus (${s.allocation} % sur ${covered.length} jours ouvrés).`,
      });
    }

    // C5 — working days of a staffing at 100 % left empty
    if (s.allocation >= 100) {
      const empty = covered.map(isoDate).filter((d) => !totals.has(d));
      if (empty.length) {
        out.push({
          code: "C5", severity: "warning", dates: empty,
          message: `${empty.length} jour${empty.length > 1 ? "s" : ""} ouvré${empty.length > 1 ? "s" : ""} sans saisie sur « ${s.missionTitle} » (staffé à 100 %) : ${list(empty)}.`,
        });
      }
    }

    // C7 — billable entry on a staffing whose rates are incomplete (warning, ADMIN only)
    if (declared > 0 && s.ratesIncomplete) {
      out.push({ code: "C7", severity: "warning", adminOnly: true, dates: [], message: `Taux incomplets sur « ${s.missionTitle} » : la marge de ces jours ne peut pas être calculée.` });
    }

    // C6 — billable entry on a mission whose status is not ACTIVE
    if (declared > 0 && s.missionStatus !== "ACTIVE") {
      const dates = billable.filter((e) => e.staffingId === s.id).map((e) => isoDate(toDay(e.date)));
      out.push({ code: "C6", severity: "warning", dates, message: `Jours facturés sur « ${s.missionTitle} », mission qui n'est pas active.` });
    }
  }
  return out;
}

export const hasBlocking = (f: Finding[]) => f.some((x) => x.severity === "block");
export const warnings = (f: Finding[]) => f.filter((x) => x.severity === "warning");

/** Next calendar day after `d` (exported for callers building date ranges). */
export const nextDay = (d: Date) => addDays(toDay(d), 1);
