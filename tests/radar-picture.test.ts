import { describe, expect, it } from "vitest";
import { computePicture, endingWithin, monthsToEcc2027, type FactRow } from "@/lib/radar/picture";
import { computeHeat, isoWeekOf, pushHistory, type HeatInput } from "@/lib/radar/heat";

const NOW = new Date("2026-12-18T10:00:00Z");
let n = 0;
const f = (type: FactRow["type"], data: Record<string, unknown>, days = 10, quote = "citation"): FactRow =>
  ({ id: `f${++n}`, type, data, quote, confidence: 0.8, observedAt: new Date(NOW.getTime() - days * 86_400_000), evidenceId: `e${n}` });
const heatOf = (facts: FactRow[], o: Partial<HeatInput> = {}) =>
  computeHeat({ picture: computePicture(facts, NOW), now: NOW, fit: 50, accountStatus: "PROSPECT", contacts: 0, pastMissions: 0, evidenceLast30: 1, evidencePrev90: 1, ...o });

describe("SAP picture", () => {
  it("installed base with confidence, current project, integrators, contracts, open roles", () => {
    const p = computePicture([
      f("SAP_PRODUCT", { product: "ECC", version: "6.0" }, 20), f("SAP_PRODUCT", { product: "ECC", version: null }, 300),
      f("PROJECT", { projectType: "MIGRATION", phase: "TENDER", startDate: "2027-09" }, 5),
      f("PARTNER", { partner: "Kéranis Conseil", role: "TMA" }), f("PARTNER", { partner: "KERANIS CONSEIL" }),
      f("CONTRACT", { amount: 480000, start: "2024-09-01", end: "2027-09-01", holderSiren: "811223346" }),
      f("HIRING", { module: "SAP FI-CO" }, 30), f("HIRING", { module: "SAP MM" }, 200),
    ], NOW);
    expect(p.installedBase[0]).toMatchObject({ product: "ECC", version: "6.0", status: "in_use" });
    expect(p.installedBase[0].confidence).toBeGreaterThan(0.8);
    expect(p.installedBase[0].evidenceIds).toHaveLength(2);
    expect(p.project).toMatchObject({ projectType: "MIGRATION", phase: "TENDER", startDate: "2027-09" });
    expect(p.integrators).toHaveLength(1);
    expect(p.contracts[0]).toMatchObject({ end: "2027-09-01", amount: 480000 });
    expect(p.openRoles.map((r) => r.module)).toEqual(["SAP FI-CO"]);
  });
  it("migration pressure: ECC without S/4HANA rises towards the end of 2027", () => {
    expect(monthsToEcc2027(NOW)).toBe(12);
    const p = computePicture([f("SAP_PRODUCT", { product: "ECC" })], NOW);
    expect(p.pressure).toMatchObject({ ecc: true, s4: "none" });
    expect(p.pressure.level).toBeCloseTo(2 / 3, 2);
    expect(p.pressure.label).toContain("12 mois");
    expect(computePicture([f("SAP_PRODUCT", { product: "ECC" })], new Date("2027-11-01T00:00:00Z")).pressure.level).toBeGreaterThan(p.pressure.level);
  });
  it("shows contradictions instead of hiding them", () => {
    const p = computePicture([f("PROJECT", { projectType: "MIGRATION", phase: "RUN" }, 60), f("PROJECT", { projectType: "MIGRATION", phase: "TENDER" }, 5), f("SAP_PRODUCT", { product: "ECC", version: "6.0" }), f("SAP_PRODUCT", { product: "ECC", version: "5.0" })], NOW);
    expect(p.contradictions.join(" ")).toMatch(/en production.*appel d'offres/);
    expect(p.contradictions.join(" ")).toContain("versions différentes");
  });
  it("renewals: contracts ending within the window", () => {
    expect(endingWithin("2027-09-01", NOW, 12)).toBe(true);
    expect(endingWithin("2028-09-01", NOW, 12)).toBe(false);
    expect(endingWithin("2028-05-01", NOW, 18)).toBe(true);
    expect(endingWithin("2026-03-01", NOW, 18)).toBe(false);
  });
});

describe("heat", () => {
  it("an ECC account with no S/4HANA needs more than the same account with an S/4HANA go-live", () => {
    const ecc = [f("SAP_PRODUCT", { product: "ECC" })];
    const live = [...ecc, f("SAP_PRODUCT", { product: "S/4HANA" }), f("PROJECT", { projectType: "MIGRATION", phase: "HYPERCARE" })];
    const a = heatOf(ecc), b = heatOf(live);
    expect(a.values.need).toBeGreaterThan(b.values.need);
    expect(computePicture(live, NOW).pressure.s4).toBe("live");
  });
  it("a contract ending within 12 months adds to timing and sets the renewal flag; an integrator lowers access", () => {
    const base = [f("SAP_PRODUCT", { product: "ECC" })];
    const withContract = [...base, f("CONTRACT", { amount: 1, start: "2024-09-01", end: "2027-09-01" }), f("PARTNER", { partner: "Kéranis Conseil" })];
    const a = heatOf(base), b = heatOf(withContract);
    expect(b.values.timing).toBeGreaterThan(a.values.timing);
    expect(b.flags).toMatchObject({ renewal: true, subcontracting: true });
    expect(b.values.access).toBeLessThan(a.values.access);
  });
  it("weights scale the components and the breakdown adds up", () => {
    const h = heatOf([f("SAP_PRODUCT", { product: "ECC" }), f("PROJECT", { projectType: "MIGRATION", phase: "TENDER" })], { accountStatus: "CLIENT", fit: 100, evidenceLast30: 4, evidencePrev90: 3 });
    expect(h.heat).toBe(h.breakdown.reduce((t, b) => t + b.points, 0));
    expect(h.breakdown.map((b) => b.max)).toEqual([30, 25, 20, 15, 10]);
    expect(h.heat).toBeGreaterThan(80);
  });
  it("keeps 12 weekly values for the sparkline", () => {
    expect(isoWeekOf(new Date("2026-12-18T00:00:00Z"))).toBe("2026-W51");
    let h: { week: string; heat: number }[] = [];
    for (let i = 0; i < 15; i++) h = pushHistory(h, new Date(NOW.getTime() - (14 - i) * 7 * 86_400_000), i);
    expect(h).toHaveLength(12);
    expect(pushHistory(h, NOW, 99).at(-1)).toEqual({ week: "2026-W51", heat: 99 });
  });
});
