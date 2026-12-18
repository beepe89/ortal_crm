import { describe, expect, it } from "vitest";
import { checkReport, type CheckEntry, type CheckStaffing } from "@/lib/activity-checks";
import { utcDay, workingDaysOfMonth } from "@/lib/calendar";

const JAN = utcDay(2027, 0, 1);
const d = (n: number) => utcDay(2027, 0, n);
const st = (over: Partial<CheckStaffing> = {}): CheckStaffing => ({
  id: "s1", consultantId: "c1", startDate: d(1), endDate: null, allocation: 100, missionStatus: "ACTIVE", missionTitle: "Run FI", ...over,
});
const bill = (n: number, days = 1, staffingId = "s1"): CheckEntry => ({ date: d(n), kind: "BILLABLE", staffingId, days });
const fullMonth = () => workingDaysOfMonth(JAN).map((x) => ({ date: x, kind: "BILLABLE" as const, staffingId: "s1", days: 1 }));
const codes = (entries: CheckEntry[], staffings = [st()], comment: string | null = null) =>
  checkReport({ month: JAN, consultantId: "c1", entries, comment }, staffings).map((f) => `${f.code}:${f.severity}`);

describe("C1 — more than 1 day on a date", () => {
  it("passes with ½ + ½", () => expect(codes([...fullMonth().filter((e) => e.date.getUTCDate() !== 4), bill(4, 0.5), { date: d(4), kind: "INTERNAL", staffingId: null, days: 0.5 }])).not.toContain("C1:block"));
  it("blocks 1 + ½", () => expect(codes([...fullMonth(), { date: d(4), kind: "INTERNAL", staffingId: null, days: 0.5 }])).toContain("C1:block"));
});

describe("C2 — billable outside the staffing", () => {
  it("passes inside the period", () => expect(codes(fullMonth())).not.toContain("C2:block"));
  it("blocks before the start or on another consultant's staffing", () => {
    expect(codes([bill(4)], [st({ startDate: d(10) })])).toContain("C2:block");
    expect(codes([bill(4)], [st({ consultantId: "c2" })])).toContain("C2:block");
  });
});

describe("C3 — billable on a weekend or public holiday", () => {
  it("passes on working days", () => expect(codes(fullMonth()).some((c) => c.startsWith("C3"))).toBe(false));
  it("blocks without a comment, warns with one", () => {
    expect(codes([...fullMonth(), bill(2)])).toContain("C3:block"); // Saturday 2 January
    expect(codes([...fullMonth(), bill(1)], [st()], "Bascule de clôture le 1er janvier")).toContain("C3:warning"); // public holiday
  });
});

describe("C4 — more billable days than allocation allows", () => {
  it("passes at the expected level", () => expect(codes(fullMonth(), [st({ allocation: 100 })])).not.toContain("C4:warning"));
  it("warns above working days × allocation + 1", () => expect(codes(fullMonth(), [st({ allocation: 50 })])).toContain("C4:warning"));
});

describe("C5 — working days of a 100 % staffing left empty", () => {
  it("passes when every working day is filled", () => expect(codes(fullMonth())).not.toContain("C5:warning"));
  it("warns on empty days", () => expect(codes(fullMonth().slice(3))).toContain("C5:warning"));
});

describe("C6 — billable on a mission that is not active", () => {
  it("passes on an active mission", () => expect(codes(fullMonth())).not.toContain("C6:warning"));
  it("warns on a mission on hold", () => expect(codes(fullMonth(), [st({ missionStatus: "ON_HOLD" })])).toContain("C6:warning"));
});

describe("C7 — billable on a staffing with incomplete rates (ADMIN only)", () => {
  it("passes when rates are complete", () => expect(codes(fullMonth(), [st({ ratesIncomplete: false })])).not.toContain("C7:warning"));
  it("warns, flagged for ADMIN only, when rates are missing", () => {
    const f = checkReport({ month: JAN, consultantId: "c1", entries: fullMonth() }, [st({ ratesIncomplete: true })]).find((x) => x.code === "C7");
    expect(f).toMatchObject({ severity: "warning", adminOnly: true });
  });
});
