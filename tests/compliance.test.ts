import { describe, expect, it } from "vitest";
import { docState, supplierCompliance, vigilanceExpiry } from "@/lib/compliance";

const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day));

describe("vigilance certificate (spec F4 acceptance)", () => {
  const issued = d(2027, 1, 1);
  const doc = { type: "URSSAF_VIGILANCE" as const, expiresAt: vigilanceExpiry(issued) };
  it("expires six months after issue", () => expect(doc.expiresAt.toISOString().slice(0, 10)).toBe("2027-07-01"));
  it("is green until 31 May, orange from 1 June, red from 1 July", () => {
    expect(docState(doc, d(2027, 5, 31))).toBe("valid");
    expect(docState(doc, d(2027, 6, 1))).toBe("expiring");
    expect(docState(doc, d(2027, 6, 30))).toBe("expiring");
    expect(docState(doc, d(2027, 7, 1))).toBe("expired");
  });
  it("drives the supplier status", () => {
    expect(supplierCompliance([doc], d(2027, 3, 1))).toBe("ok");
    expect(supplierCompliance([doc], d(2027, 6, 10))).toBe("warning");
    expect(supplierCompliance([doc], d(2027, 7, 2))).toBe("blocking");
  });
});

describe("supplier status", () => {
  const today = d(2027, 3, 1);
  it("requires nothing: no documents is neutral, no vigilance certificate is not an error", () => {
    expect(supplierCompliance([], today)).toBe("none");
    expect(supplierCompliance([{ type: "RC_PRO_INSURANCE", expiresAt: d(2028, 1, 1) }], today)).toBe("ok");
  });
  it("ignores an expired certificate replaced by a valid one", () =>
    expect(supplierCompliance([
      { type: "URSSAF_VIGILANCE", expiresAt: d(2026, 12, 1) },
      { type: "URSSAF_VIGILANCE", expiresAt: d(2027, 8, 1) },
    ], today)).toBe("ok"));
  it("is orange when another document expires within 30 days", () =>
    expect(supplierCompliance([
      { type: "URSSAF_VIGILANCE", expiresAt: d(2027, 8, 1) },
      { type: "RC_PRO_INSURANCE", expiresAt: d(2027, 3, 20) },
    ], today)).toBe("warning"));
});
