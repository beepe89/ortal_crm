// Consultant availability from staffings (spec F5 "Availability"; also used by the profile page).
// Pure helpers take the staffings as input; dates are UTC days.

export type StaffingLoad = { startDate: Date; endDate: Date | null; allocation: number };

const monthStart = (y: number, m: number) => new Date(Date.UTC(y, m, 1));
const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0));

/** Sum of allocations of staffings overlapping the month (may exceed 100: over-allocation is allowed). */
export function monthLoad(staffings: StaffingLoad[], month: Date): number {
  const s = monthStart(month.getUTCFullYear(), month.getUTCMonth());
  const e = monthEnd(month.getUTCFullYear(), month.getUTCMonth());
  return staffings
    .filter((st) => st.startDate <= e && (st.endDate === null || st.endDate >= s))
    .reduce((sum, st) => sum + st.allocation, 0);
}

/** Free capacity in a month: 100 − load, floored at 0. */
export const freeCapacity = (staffings: StaffingLoad[], month: Date) => Math.max(0, 100 - monthLoad(staffings, month));

/** Load of the next `n` months starting with the month of `from`. */
export function upcomingLoad(staffings: StaffingLoad[], from: Date, n = 6): { month: Date; load: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const month = monthStart(from.getUTCFullYear(), from.getUTCMonth() + i);
    return { month, load: monthLoad(staffings, month) };
  });
}

/**
 * First day on which the consultant has at least `minPercent` free capacity: today if already the case,
 * else the day after the end of the staffings that block it. Null when an open-ended staffing blocks it.
 */
export function availableFrom(staffings: StaffingLoad[], today: Date, minPercent = 50): Date | null {
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const loadOn = (t: number) =>
    staffings.filter((s) => day(s.startDate) <= t && (s.endDate === null || day(s.endDate) >= t)).reduce((a, s) => a + s.allocation, 0);
  let t = day(today);
  // candidate days: today, then each staffing end + 1 day, in order
  const candidates = [t, ...staffings.filter((s) => s.endDate).map((s) => day(s.endDate!) + 86_400_000)].filter((c) => c >= t).sort((a, b) => a - b);
  for (const c of candidates) {
    t = c;
    if (100 - loadOn(t) >= minPercent) return new Date(t);
  }
  return null;
}
