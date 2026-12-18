import { describe, expect, it } from "vitest";
import { activationProblems, costRate, forecastDays, idleDays, milestonesDue, periodRange, staffingFigures } from "@/lib/margin";
import { canSeeConsultantRate, canSeeDailyCost, canSeeSellRate, consultantMayOpen, marginView, redactConsultant, redactStaffing } from "@/lib/rates-access";
import { utcDay } from "@/lib/calendar";

type S = { sellRate: number | null; consultantRate: number | null; consultant: { contractType: "FREELANCE" | "EMPLOYEE"; dailyCost: number | null; user: { name: string } } };
const free = (over: Partial<S> = {}): S => ({ sellRate: 900, consultantRate: 700, consultant: { contractType: "FREELANCE", dailyCost: null, user: { name: "Alice" } }, ...over });
const emp = (over: Partial<S> = {}): S => ({ sellRate: 800, consultantRate: null, consultant: { contractType: "EMPLOYEE", dailyCost: 420, user: { name: "Chloé" } }, ...over });

describe("cost rate", () => {
  it("is the staffing's consultant rate for a freelance, the daily cost for an employee", () => {
    expect(costRate(free())).toBe(700);
    expect(costRate(emp())).toBe(420);
    expect(costRate(free({ consultantRate: null }))).toBeNull();
  });
});

describe("activation (mission → ACTIVE)", () => {
  const tm = (staffings: S[]) => ({ billingType: "TIME_AND_MATERIALS" as const, fixedAmount: null, staffings, milestones: [] });
  it("passes when every rate is there", () => expect(activationProblems(tm([free(), emp()]))).toEqual([]));
  it("refuses a freelance without either rate", () => {
    expect(activationProblems(tm([free({ sellRate: null })]))).toEqual(["Alice : TJM client manquant."]);
    expect(activationProblems(tm([free({ consultantRate: null })]))).toEqual(["Alice : taux consultant manquant."]);
  });
  it("refuses an employee without daily cost", () =>
    expect(activationProblems(tm([emp({ consultant: { contractType: "EMPLOYEE", dailyCost: null, user: { name: "Chloé" } } })]))).toHaveLength(1));
  it("fixed price: no sell rate needed, milestones must equal the fixed amount", () => {
    const fp = (fixedAmount: number | null, amounts: number[]) => ({
      billingType: "FIXED_PRICE" as const, fixedAmount, staffings: [free({ sellRate: null })],
      milestones: amounts.map((amount) => ({ amount, status: "PLANNED" as const })),
    });
    expect(activationProblems(fp(60000, [20000, 20000, 20000]))).toEqual([]);
    expect(activationProblems(fp(60000, [20000, 20000]))[0]).toContain("somme des jalons");
    expect(activationProblems(fp(null, []))[0]).toContain("montant forfaitaire manquant");
  });
});

describe("figures", () => {
  it("time and materials: days × rates", () => {
    expect(staffingFigures(20, 900, 700, "TIME_AND_MATERIALS")).toEqual({ revenue: 18000, cost: 14000, margin: 4000, marginPct: 4000 / 18000 });
  });
  it("missing rate: margin cannot be computed", () => expect(staffingFigures(10, null, 700, "TIME_AND_MATERIALS").margin).toBeNull());
  it("fixed price: monthly revenue is the milestones due that month, independent of days", () => {
    expect(staffingFigures(20, 900, 700, "FIXED_PRICE")).toMatchObject({ revenue: 0, cost: 14000 });
    const ms = [
      { dueDate: utcDay(2027, 0, 15), status: "PLANNED" as const, amount: 20000 },
      { dueDate: utcDay(2027, 1, 15), status: "INVOICED" as const, amount: 15000 },
      { dueDate: utcDay(2027, 0, 31), status: "CANCELLED" as const, amount: 5000 },
    ];
    expect(milestonesDue(ms, utcDay(2027, 0, 1), utcDay(2027, 1, 1)).map((m) => m.amount)).toEqual([20000]);
  });
  it("forecast days: working days in the staffing period × allocation, to the half day", () => {
    expect(forecastDays({ startDate: utcDay(2026, 0, 1), endDate: null, allocation: 100 }, utcDay(2027, 0, 1))).toBe(20);
    expect(forecastDays({ startDate: utcDay(2027, 0, 18), endDate: null, allocation: 50 }, utcDay(2027, 0, 1))).toBe(5);
  });
  it("idle days: working days with no billable entry", () => expect(idleDays(utcDay(2027, 0, 1), new Set(["2027-01-04", "2027-01-05"]))).toBe(18));
  it("periods and previous periods", () => {
    const q = periodRange("quarter", utcDay(2026, 11, 18));
    expect([q.label, q.from.toISOString().slice(0, 10), q.to.toISOString().slice(0, 10), q.previous.from.toISOString().slice(0, 10)]).toEqual(["T4 2026", "2026-10-01", "2027-01-01", "2026-07-01"]);
    expect(periodRange("month", utcDay(2026, 11, 18)).label).toBe("Décembre 2026");
  });
});

describe("who sees what (spec F3)", () => {
  const admin = { id: "a", role: "ADMIN" as const }, com = { id: "c", role: "COMMERCIAL" as const }, mgr = { id: "m", role: "MANAGER" as const }, cons = { id: "u1", role: "CONSULTANT" as const };
  it("sell rate", () => {
    expect([admin, com].every((v) => canSeeSellRate(v, { managerId: "x" }))).toBe(true);
    expect(canSeeSellRate(mgr, { managerId: "m" })).toBe(true);
    expect(canSeeSellRate(mgr, { managerId: "x" })).toBe(false);
    expect(canSeeSellRate(cons, { managerId: "u1" })).toBe(false);
  });
  it("consultant rate, daily cost, margin", () => {
    expect(canSeeConsultantRate(cons, "u1")).toBe(true);
    expect(canSeeConsultantRate(cons, "u2")).toBe(false);
    expect(canSeeConsultantRate(com, "u1")).toBe(false);
    expect([admin, com, mgr, cons].map(canSeeDailyCost)).toEqual([true, false, false, false]);
    expect([admin, com, mgr, cons].map(marginView)).toEqual(["full", "percent", "none", "none"]);
  });
  it("redaction removes the keys", () => {
    const s = redactStaffing({ id: "s", sellRate: 900, consultantRate: 700 }, cons, { managerId: "m", consultantUserId: "u1" });
    expect(Object.keys(s).sort()).toEqual(["consultantRate", "id"]);
    expect(Object.keys(redactStaffing({ id: "s", sellRate: 900, consultantRate: 700 }, mgr, { managerId: "m", consultantUserId: "u1" })).sort()).toEqual(["id", "sellRate"]);
    expect(Object.keys(redactConsultant({ id: "c", targetRate: 700, dailyCost: 400 }, mgr, "u1")).sort()).toEqual(["id", "targetRate"]);
  });
  it("a consultant only opens their dashboard, activity and own profile", () => {
    expect(["/dashboard", "/activity/2026-12", "/profiles/c1", "/profiles/c1/import"].every((p) => consultantMayOpen(p, "c1"))).toBe(true);
    expect(["/missions/m1", "/profiles/c2", "/finance", "/opportunities", "/accounts"].some((p) => consultantMayOpen(p, "c1"))).toBe(false);
  });
});
