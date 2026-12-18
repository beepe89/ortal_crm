import { describe, expect, it } from "vitest";
import { availableFrom, freeCapacity, monthLoad, upcomingLoad } from "@/lib/availability";

const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day));

describe("availability", () => {
  const st = [
    { startDate: d(2026, 11, 1), endDate: d(2027, 1, 31), allocation: 100 },
    { startDate: d(2027, 1, 10), endDate: null, allocation: 50 },
  ];
  it("sums overlapping allocations per month, over 100 allowed", () => {
    expect(monthLoad(st, d(2026, 12, 1))).toBe(100);
    expect(monthLoad(st, d(2027, 1, 1))).toBe(150);
    expect(monthLoad(st, d(2027, 2, 1))).toBe(50);
    expect(freeCapacity(st, d(2027, 1, 1))).toBe(0);
    expect(freeCapacity(st, d(2027, 2, 1))).toBe(50);
  });
  it("lists the next months", () => expect(upcomingLoad(st, d(2026, 12, 18), 3).map((x) => x.load)).toEqual([100, 150, 50]));
  it("finds the first day with enough free capacity", () => {
    expect(availableFrom(st, d(2026, 12, 18))?.toISOString().slice(0, 10)).toBe("2027-02-01");
    expect(availableFrom(st, d(2026, 12, 18), 60)).toBeNull();
    expect(availableFrom([], d(2026, 12, 18))?.toISOString().slice(0, 10)).toBe("2026-12-18");
  });
});
