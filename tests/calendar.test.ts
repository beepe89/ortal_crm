import { describe, expect, it } from "vitest";
import {
  daysOfMonth,
  easterSunday,
  formatMonth,
  frenchHolidays,
  holidayName,
  isoDate,
  isWorkingDay,
  parseMonth,
  utcDay,
  workingDaysOfMonth,
} from "@/lib/calendar";

describe("easterSunday", () => {
  it.each([
    [2024, "2024-03-31"],
    [2025, "2025-04-20"],
    [2026, "2026-04-05"],
    [2027, "2027-03-28"],
    [2028, "2028-04-16"],
  ])("Pâques %i = %s", (year, expected) => {
    expect(isoDate(easterSunday(year))).toBe(expected);
  });
});

describe("frenchHolidays 2027", () => {
  const h = frenchHolidays(2027);

  it("compte les 11 jours fériés légaux", () => {
    expect(h.size).toBe(11);
  });

  it("place les fêtes à date fixe", () => {
    for (const d of ["2027-01-01", "2027-05-01", "2027-05-08", "2027-07-14", "2027-08-15", "2027-11-01", "2027-11-11", "2027-12-25"]) {
      expect(h.has(d), d).toBe(true);
    }
  });

  it("place les fêtes mobiles d'après Pâques (28 mars 2027)", () => {
    expect(h.get("2027-03-29")).toBe("Lundi de Pâques");
    expect(h.get("2027-05-06")).toBe("Ascension");
    expect(h.get("2027-05-17")).toBe("Lundi de Pentecôte");
  });
});

describe("jours ouvrés", () => {
  it("exclut week-ends et jours fériés", () => {
    expect(isWorkingDay(utcDay(2027, 0, 1))).toBe(false); // vendredi férié
    expect(isWorkingDay(utcDay(2027, 0, 2))).toBe(false); // samedi
    expect(isWorkingDay(utcDay(2027, 0, 4))).toBe(true); // lundi
    expect(isWorkingDay(utcDay(2027, 2, 29))).toBe(false); // lundi de Pâques
    expect(holidayName(utcDay(2027, 4, 6))).toBe("Ascension");
  });

  it("janvier 2027 : 31 jours, 20 jours ouvrés", () => {
    const jan = utcDay(2027, 0, 1);
    expect(daysOfMonth(jan)).toHaveLength(31);
    expect(workingDaysOfMonth(jan)).toHaveLength(20);
  });

  it("mai 2027 : 19 jours ouvrés (Ascension et Pentecôte en semaine, 1er et 8 mai un samedi)", () => {
    expect(workingDaysOfMonth(utcDay(2027, 4, 1))).toHaveLength(19);
  });

  it("février 2028 (bissextile) : 29 jours", () => {
    expect(daysOfMonth(utcDay(2028, 1, 1))).toHaveLength(29);
  });
});

describe("parseMonth / formatMonth", () => {
  it("lit et écrit AAAA-MM", () => {
    expect(isoDate(parseMonth("2027-01")!)).toBe("2027-01-01");
    expect(formatMonth(utcDay(2027, 11, 1))).toBe("2027-12");
  });

  it("refuse les formats invalides", () => {
    for (const raw of ["2027-13", "2027-1", "janvier", "", null, undefined]) expect(parseMonth(raw)).toBeNull();
  });
});
