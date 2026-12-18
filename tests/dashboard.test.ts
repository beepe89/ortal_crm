import { describe, expect, it } from "vitest";
import { DEFAULT_PROBABILITY, OPEN_STAGES, workingDaysLeft } from "@/lib/dashboard";
import { utcDay } from "@/lib/calendar";

describe("dashboard helpers", () => {
  it("counts the working days left after today (Friday 18 December 2026 → 8, Christmas excluded)", () => {
    expect(workingDaysLeft(utcDay(2026, 11, 18))).toBe(8);
    expect(workingDaysLeft(utcDay(2026, 11, 31))).toBe(0);
  });
  it("weights open stages with a default probability when none is set", () => {
    expect(OPEN_STAGES.map((s) => DEFAULT_PROBABILITY[s])).toEqual([10, 30, 50, 75]);
  });
});
