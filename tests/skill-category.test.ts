import { describe, expect, it } from "vitest";
import { pickCategory, UNCLASSIFIED } from "@/lib/skill-category";
import { buildProposals } from "@/lib/profile-import";
import type { CvExtraction } from "@/lib/llm/prompts/cv-extract";

describe("skill category from an import", () => {
  const cats = ["S/4HANA", "PMO", "Intégration"];
  it("keeps an existing category, case-insensitive", () => {
    expect(pickCategory("s/4hana", cats)).toBe("S/4HANA");
    expect(pickCategory("intégration", cats)).toBe("Intégration");
  });
  it("falls back to « À classer » for unknown, empty or missing suggestions", () => {
    expect(pickCategory("Logistique", cats)).toBe(UNCLASSIFIED);
    expect(pickCategory("", cats)).toBe(UNCLASSIFIED);
    expect(pickCategory(null, cats)).toBe(UNCLASSIFIED);
    expect(pickCategory(undefined, cats)).toBe(UNCLASSIFIED);
  });
  it("carries the suggested category on an off-catalogue skill", () => {
    const x = { fullName: null, title: null, location: null, summary: null, experiences: [], certifications: [],
      skills: [{ name: "SAP GTS", years: 3, category: "S/4HANA", evidence: "GTS" }, { name: "EDI", years: null, evidence: "EDI" }] } as CvExtraction;
    const p = buildProposals(x, null, [{ id: "fi", name: "S/4HANA Finance (FI)", category: "S/4HANA" }], []);
    const gts = p.find((q) => q.label === "SAP GTS")!;
    const edi = p.find((q) => q.label === "EDI")!;
    expect(gts.apply).toMatchObject({ type: "offCatalogSkill", category: "S/4HANA" });
    expect(gts.detail).toContain("catégorie proposée : S/4HANA");
    expect(edi.apply).toMatchObject({ type: "offCatalogSkill", category: UNCLASSIFIED });
  });
});
