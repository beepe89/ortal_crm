import { describe, expect, it } from "vitest";
import { parisDay, dueOn, lastWorkingDay, needsReminder, parseOffsets, reminderDate, shiftWorkingDays } from "@/lib/jobs/schedule";
import { isoDate, utcDay } from "@/lib/calendar";

const JAN = utcDay(2027, 0, 1);
const kinds = parseOffsets("-5,-2,+1", "+3");
const k = (code: string) => kinds.find((x) => x.code === code)!;

describe("reminder calendar (January 2027, M = Friday 29 January)", () => {
  it("finds the last working day", () => expect(isoDate(lastWorkingDay(JAN))).toBe("2027-01-29"));
  it("places M−5, M−2, M+1 and M+3 in working days", () => {
    expect(isoDate(reminderDate(JAN, k("m-5")))).toBe("2027-01-22");
    expect(isoDate(reminderDate(JAN, k("m-2")))).toBe("2027-01-27");
    expect(isoDate(reminderDate(JAN, k("m+1")))).toBe("2027-02-01");
    expect(isoDate(reminderDate(JAN, k("m+3")))).toBe("2027-02-03");
  });
  it("skips weekends and public holidays", () => {
    expect(isoDate(shiftWorkingDays(utcDay(2027, 4, 7), 1))).toBe("2027-05-10"); // Friday 7 May → Monday 10 May
    expect(isoDate(shiftWorkingDays(utcDay(2027, 4, 18), -1))).toBe("2027-05-14"); // over Whit Monday 17 May
  });
  it("tells which reminders are due on a given day", () => {
    expect(dueOn(utcDay(2027, 0, 22), kinds).map((x) => x.kind.code)).toEqual(["m-5"]);
    expect(dueOn(utcDay(2027, 1, 3), kinds).map((x) => `${x.kind.code}:${isoDate(x.month)}`)).toEqual(["m+3:2027-01-01"]);
    expect(dueOn(utcDay(2027, 0, 25), kinds)).toEqual([]);
  });
});

describe("Paris calendar day", () => {
  it("uses the date in Europe/Paris, not UTC", () => {
    expect(isoDate(parisDay(new Date("2027-01-21T23:30:00Z")))).toBe("2027-01-22");
    expect(dueOn(new Date("2027-01-21T23:30:00Z"), kinds).map((x) => x.kind.code)).toEqual(["m-5"]);
  });
});

describe("recipients", () => {
  const staffed = { consultantId: "c1", active: true, staffings: [{ startDate: utcDay(2026, 10, 1), endDate: null }] };
  it("reminds a staffed consultant whose report is missing or a draft", () => {
    expect(needsReminder({ ...staffed, reportStatus: null }, JAN, k("m-5"))).toBe(true);
    expect(needsReminder({ ...staffed, reportStatus: "DRAFT" }, JAN, k("m-2"))).toBe(true);
  });
  it("does not remind a consultant who submitted, nor an inactive or unstaffed one", () => {
    expect(needsReminder({ ...staffed, reportStatus: "SUBMITTED" }, JAN, k("m-5"))).toBe(false);
    expect(needsReminder({ ...staffed, active: false, reportStatus: null }, JAN, k("m-5"))).toBe(false);
    expect(needsReminder({ ...staffed, staffings: [{ startDate: utcDay(2027, 1, 1), endDate: null }], reportStatus: null }, JAN, k("m-5"))).toBe(false);
  });
  it("reminds a rejected report only after month end", () => {
    expect(needsReminder({ ...staffed, reportStatus: "REJECTED" }, JAN, k("m-2"))).toBe(false);
    expect(needsReminder({ ...staffed, reportStatus: "REJECTED" }, JAN, k("m+1"))).toBe(true);
  });
});
