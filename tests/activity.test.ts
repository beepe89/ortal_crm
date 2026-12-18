import { describe, expect, it } from "vitest";
import {
  canDo,
  checkDateInMonth,
  checkDateInStaffing,
  checkDayTotals,
  checkKindStaffing,
  checkStaffingOwner,
  prefill,
  roundHalfDay,
  staffingCovers,
  validateEntries,
  type EntryInput,
  type StaffingPeriod,
} from "@/lib/activity";
import { isoDate, utcDay, workingDaysOfMonth } from "@/lib/calendar";

const JAN = utcDay(2027, 0, 1);
const d = (day: number, month0 = 0) => utcDay(2027, month0, day);
const st = (id: string, allocation: number, start = d(1), end: Date | null = null, consultantId = "c1"): StaffingPeriod => ({
  id, consultantId, startDate: start, endDate: end, allocation,
});
const bill = (date: Date, staffingId: string, days = 1): EntryInput => ({ date, kind: "BILLABLE", staffingId, days });

describe("invariant : date dans le mois", () => {
  it("accepte une date du mois", () => expect(checkDateInMonth(JAN, bill(d(15), "s1"))).toBeNull());
  it("refuse une date d'un autre mois", () => expect(checkDateInMonth(JAN, bill(d(1, 1), "s1"))).toMatch(/n'appartient pas/));
});

describe("invariant : jour facturable rattaché à un staffing", () => {
  it("refuse un facturable sans staffing", () =>
    expect(checkKindStaffing({ date: d(4), kind: "BILLABLE", staffingId: null, days: 1 })).toMatch(/rattaché/));
  it("refuse une absence rattachée à un staffing", () =>
    expect(checkKindStaffing({ date: d(4), kind: "ABSENCE", staffingId: "s1", days: 1 })).toMatch(/seul un jour facturable/));
  it("accepte interne et absence sans staffing", () => {
    expect(checkKindStaffing({ date: d(4), kind: "INTERNAL", staffingId: null, days: 0.5 })).toBeNull();
    expect(checkKindStaffing({ date: d(4), kind: "ABSENCE", staffingId: null, days: 1 })).toBeNull();
  });
});

describe("invariant : le staffing appartient au consultant", () => {
  it("accepte son propre staffing", () => expect(checkStaffingOwner("c1", st("s1", 100), bill(d(4), "s1"))).toBeNull());
  it("refuse le staffing d'un autre consultant", () =>
    expect(checkStaffingOwner("c1", st("s9", 100, d(1), null, "c2"), bill(d(4), "s9"))).toMatch(/pas un staffing de ce consultant/));
  it("refuse un staffing inconnu", () => expect(checkStaffingOwner("c1", undefined, bill(d(4), "inconnu"))).toMatch(/pas un staffing/));
});

describe("invariant : date dans la période du staffing", () => {
  const s = st("s1", 100, d(10), d(20));
  it("accepte les bornes incluses", () => {
    expect(checkDateInStaffing(s, bill(d(10), "s1"))).toBeNull();
    expect(checkDateInStaffing(s, bill(d(20), "s1"))).toBeNull();
  });
  it("refuse avant et après", () => {
    expect(checkDateInStaffing(s, bill(d(8), "s1"))).toMatch(/en dehors/);
    expect(checkDateInStaffing(s, bill(d(21), "s1"))).toMatch(/en dehors/);
  });
  it("compare à la journée quand le début porte une heure", () => {
    const withTime = st("s2", 100, new Date("2027-01-10T17:45:00Z"));
    expect(staffingCovers(withTime, d(10))).toBe(true);
  });
});

describe("invariant : au plus 1 jour par date", () => {
  it("accepte ½ mission A + ½ mission B", () =>
    expect(checkDayTotals([bill(d(4), "a", 0.5), bill(d(4), "b", 0.5)])).toEqual([]));
  it("refuse 1 + ½ le même jour", () =>
    expect(checkDayTotals([bill(d(4), "a", 1), bill(d(4), "b", 0.5)])[0]).toMatch(/1,5 jour déclaré/));
});

describe("validateEntries", () => {
  const staffings = [st("a", 100), st("b", 50)];
  it("valide un rapport correct", () =>
    expect(validateEntries(JAN, "c1", staffings, [bill(d(4), "a", 0.5), bill(d(4), "b", 0.5), { date: d(5), kind: "ABSENCE", staffingId: null, days: 1 }])).toEqual([]));
  it("refuse une valeur autre que ½ ou 1", () =>
    expect(validateEntries(JAN, "c1", staffings, [bill(d(4), "a", 0.3)]).join()).toMatch(/½ et 1/));
  it("refuse une ligne en double", () =>
    expect(validateEntries(JAN, "c1", staffings, [bill(d(4), "a", 0.5), bill(d(4), "a", 0.5)]).join()).toMatch(/double/));
  it("cumule les erreurs", () =>
    expect(validateEntries(JAN, "c1", staffings, [bill(d(4), "a", 1), bill(d(4), "b", 1), bill(d(3, 1), "a")]).length).toBe(2));
});

describe("prefill", () => {
  const workingJan = workingDaysOfMonth(JAN).length; // 20

  it("100 % seul : 1 jour sur chaque jour ouvré", () => {
    const { entries, manualDates } = prefill(JAN, [st("a", 100)], []);
    expect(entries).toHaveLength(workingJan);
    expect(entries.every((e) => e.days === 1 && e.staffingId === "a" && e.kind === "BILLABLE")).toBe(true);
    expect(manualDates).toEqual([]);
  });

  it("100 % + 50 % : jours laissés vides, à saisir à la main", () => {
    const { entries, manualDates } = prefill(JAN, [st("a", 100), st("b", 50)], []);
    expect(entries).toEqual([]);
    expect(manualDates).toHaveLength(workingJan);
  });

  it("100 % + 50 % seulement sur une partie du mois : seuls ces jours sont laissés vides", () => {
    const { entries, manualDates } = prefill(JAN, [st("a", 100), st("b", 50, d(18), d(22))], []);
    expect(manualDates.map(isoDate)).toEqual(["2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22"]);
    expect(entries).toHaveLength(workingJan - 5);
  });

  it("50 % + 50 % : ½ jour sur chaque mission", () => {
    const { entries } = prefill(JAN, [st("a", 50), st("b", 50)], []);
    expect(entries).toHaveLength(workingJan * 2);
    expect(entries.every((e) => e.days === 0.5)).toBe(true);
  });

  it("75 % + 25 % : total ≤ 100 % mais arrondis à 1,5 jour, laissé à la main", () => {
    const { entries, manualDates } = prefill(JAN, [st("a", 75), st("b", 25)], []);
    expect(entries).toEqual([]);
    expect(manualDates).toHaveLength(workingJan);
  });

  it("60 % : arrondi au demi-jour (½ jour)", () => {
    expect(roundHalfDay(0.6)).toBe(0.5);
    expect(prefill(JAN, [st("a", 60)], []).entries.every((e) => e.days === 0.5)).toBe(true);
  });

  it("ne touche pas un jour déjà saisi ni les jours hors période", () => {
    const existing = [{ date: d(4), kind: "ABSENCE" as const, staffingId: null, days: 1 }];
    const { entries } = prefill(JAN, [st("a", 100, d(1), d(15))], existing);
    expect(entries.some((e) => isoDate(e.date) === "2027-01-04")).toBe(false);
    expect(entries.every((e) => e.date <= d(15))).toBe(true);
  });

  it("ignore week-ends et jours fériés", () => {
    const { entries } = prefill(JAN, [st("a", 100)], []);
    expect(entries.some((e) => isoDate(e.date) === "2027-01-01")).toBe(false);
    expect(entries.some((e) => isoDate(e.date) === "2027-01-02")).toBe(false);
  });
});

describe("canDo (workflow et droits)", () => {
  const consultant = { role: "CONSULTANT" as const, isOwner: true };
  const admin = { role: "ADMIN" as const, isOwner: false };
  const manager = { role: "MANAGER" as const, isOwner: false };

  it("le consultant édite et soumet son brouillon ou son rapport refusé", () => {
    expect(canDo("edit", "DRAFT", consultant)).toBe(true);
    expect(canDo("submit", "REJECTED", consultant)).toBe(true);
  });
  it("personne n'édite un rapport soumis ou validé", () => {
    for (const actor of [consultant, admin]) {
      expect(canDo("edit", "SUBMITTED", actor)).toBe(false);
      expect(canDo("edit", "VALIDATED", actor)).toBe(false);
    }
  });
  it("seul l'ADMIN valide, refuse et rouvre (D2)", () => {
    expect(canDo("validate", "SUBMITTED", admin)).toBe(true);
    expect(canDo("reject", "SUBMITTED", admin)).toBe(true);
    expect(canDo("reopen", "VALIDATED", admin)).toBe(true);
    for (const actor of [consultant, manager]) {
      expect(canDo("validate", "SUBMITTED", actor)).toBe(false);
      expect(canDo("reopen", "VALIDATED", actor)).toBe(false);
    }
  });
  it("on ne rouvre qu'un rapport validé, on ne valide qu'un rapport soumis", () => {
    expect(canDo("reopen", "SUBMITTED", admin)).toBe(false);
    expect(canDo("validate", "DRAFT", admin)).toBe(false);
  });
  it("un manager ne modifie pas le rapport d'un autre ; un commercial n'a pas de rapport", () => {
    expect(canDo("edit", "DRAFT", manager)).toBe(false);
    expect(canDo("edit", "DRAFT", { role: "COMMERCIAL", isOwner: true })).toBe(false);
  });
  it("l'ADMIN saisit à la place d'un consultant", () => expect(canDo("submit", "DRAFT", admin)).toBe(true));
});
