// Reminder calendar (spec F2 "Reminder schedule"): offsets in working days relative to the last
// working day of the month (M). Pure functions, tested in tests/reminders.test.ts.
import { addDays, daysOfMonth, isWorkingDay, isoDate, monthOf, shiftMonth, toDay } from "@/lib/calendar";

export type ReminderKind = { code: string; offset: number; escalation: boolean };

export function parseOffsets(raw = process.env.REMINDER_OFFSETS || "-5,-2,+1", escalation = process.env.REMINDER_ESCALATION || "+3"): ReminderKind[] {
  const code = (o: number) => `m${o < 0 ? "-" : "+"}${Math.abs(o)}`;
  const kinds = raw.split(",").map((x) => Number(x.trim())).filter((x) => Number.isFinite(x) && x !== 0);
  const esc = Number(escalation.trim());
  return [
    ...kinds.map((offset) => ({ code: code(offset), offset, escalation: false })),
    ...(Number.isFinite(esc) && esc !== 0 ? [{ code: code(esc), offset: esc, escalation: true }] : []),
  ];
}

/** Calendar day of `now` in Europe/Paris, as a UTC-midnight date (the app's date convention). */
export function parisDay(now: Date): Date {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export const lastWorkingDay = (month: Date) => daysOfMonth(month).filter(isWorkingDay).at(-1)!;

/** Moves `n` working days from `from` (negative: backwards). */
export function shiftWorkingDays(from: Date, n: number): Date {
  let d = toDay(from);
  let left = Math.abs(n);
  const step = n < 0 ? -1 : 1;
  while (left > 0) {
    d = addDays(d, step);
    if (isWorkingDay(d)) left -= 1;
  }
  return d;
}

export const reminderDate = (month: Date, kind: ReminderKind) => shiftWorkingDays(lastWorkingDay(month), kind.offset);

/** Reminders falling on `now`: before-month-end ones for the current month, after-month-end ones for the previous month. */
export function dueOn(now: Date, kinds = parseOffsets()): { month: Date; kind: ReminderKind }[] {
  const day = parisDay(now);
  const today = isoDate(day);
  const months = [monthOf(day), shiftMonth(monthOf(day), -1)];
  return months.flatMap((month) => kinds.filter((k) => isoDate(reminderDate(month, k)) === today).map((kind) => ({ month, kind })));
}

/** Every reminder of a month with its date (for the admin month view). */
export const scheduleOf = (month: Date, kinds = parseOffsets()) =>
  kinds.map((kind) => ({ kind, date: reminderDate(month, kind) })).sort((a, b) => a.date.getTime() - b.date.getTime());

export type ReminderCandidate = {
  consultantId: string;
  active: boolean;
  staffings: { startDate: Date; endDate: Date | null }[];
  reportStatus: "DRAFT" | "SUBMITTED" | "VALIDATED" | "REJECTED" | null;
};

/** Who receives a reminder: active, staffed in the month, report missing or DRAFT (or REJECTED after month end). */
export function needsReminder(c: ReminderCandidate, month: Date, kind: ReminderKind): boolean {
  if (!c.active) return false;
  const first = monthOf(month);
  const last = addDays(shiftMonth(first, 1), -1);
  const staffed = c.staffings.some((s) => toDay(s.startDate) <= last && (s.endDate === null || toDay(s.endDate) >= first));
  if (!staffed) return false;
  if (c.reportStatus === null || c.reportStatus === "DRAFT") return true;
  return kind.offset > 0 && c.reportStatus === "REJECTED";
}
