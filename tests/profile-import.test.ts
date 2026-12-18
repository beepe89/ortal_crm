import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CV_MIMES, ImportError, aliasKey, buildProposals, detectSource, extractText, levelFromYears, mapSkill, normalizeSkill } from "@/lib/profile-import";
import { CvExtraction, PROMPT_VERSION, fakeCvDefault, cvPrompt } from "@/lib/llm/prompts/cv-extract";
import { extract, fakeCallCount, resetFakeCallCount } from "@/lib/llm";

const catalog = [
  { id: "fi", name: "S/4HANA Finance (FI)" },
  { id: "sd", name: "S/4HANA SD (ventes)" },
  { id: "fiori", name: "SAP Fiori / UX" },
  { id: "abap", name: "ABAP" },
];
const aliases = [
  { alias: "sap sd", skillId: "sd" },
  { alias: "sap fiori", skillId: "fiori" },
];

describe("skill mapping", () => {
  it("normalises case, accents, punctuation and S/4 ≈ S/4HANA", () => {
    expect(normalizeSkill("S/4 Finance (FI)")).toBe(normalizeSkill("S/4HANA Finance (FI)"));
    expect(normalizeSkill("Écriture ABAP")).toBe("ecritureabap");
    expect(aliasKey("  SAP   Fiori ")).toBe("sap fiori");
  });
  it("maps exact, then normalised, then alias, else null", () => {
    expect(mapSkill("ABAP", catalog, aliases)).toBe("abap");
    expect(mapSkill("s/4 finance (fi)", catalog, aliases)).toBe("fi");
    expect(mapSkill("SAP SD", catalog, aliases)).toBe("sd");
    expect(mapSkill("Group Reporting", catalog, aliases)).toBeNull();
  });
});

describe("level from years", () => {
  it.each([[null, 1], [1, 1], [2, 2], [4.5, 2], [5, 3], [10, 3], [11, 4]])("%s years → %i", (y, l) => {
    expect(levelFromYears(y as number | null)).toBe(l);
  });
});

const extraction = (over: Partial<CvExtraction> = {}): CvExtraction => ({
  fullName: "Alice Martin",
  title: { value: "Consultante FI-CO senior", evidence: "Senior FI-CO" },
  location: null,
  summary: null,
  experiences: [],
  certifications: [],
  skills: [],
  ...over,
});
const current = {
  title: "Consultante FI-CO",
  location: "Paris",
  skills: [{ skillId: "fiori", level: 2 }, { skillId: "fi", level: 4 }],
  experiences: [{ id: "e1", title: "Consultante FI", client: "Groupe Kerlan", startDate: new Date(Date.UTC(2024, 0, 1)), endDate: new Date(Date.UTC(2026, 1, 1)) }],
  certifications: [{ name: "SAP Activate" }],
};

describe("proposals", () => {
  it("marks NEW, CHANGED, UNCHANGED, LOWER and OFF_CATALOG", () => {
    const p = buildProposals(
      extraction({
        skills: [
          { name: "S/4HANA Finance (FI)", years: 12, evidence: "12 ans" }, // 5 = current → UNCHANGED
          { name: "SAP Fiori", years: 1, evidence: "1 an" }, // 2 < 3 → LOWER
          { name: "SAP SD", years: 3, evidence: "3 ans" }, // new
          { name: "Group Reporting", years: 3, evidence: "consolidation" }, // off catalogue
        ],
        experiences: [{ title: "Consultante FI", client: "Groupe Kerlan", startDate: "2024-01", endDate: "2026-02", description: null, evidence: "Kerlan" }],
        certifications: [{ name: "SAP Activate", issuer: "SAP", year: 2023, evidence: "Activate" }],
      }),
      current,
      catalog,
      aliases,
    );
    const kind = (id: string) => p.find((x) => x.id === id)?.kind;
    expect(kind("title")).toBe("CHANGED");
    expect(kind("skill:fi")).toBe("UNCHANGED");
    expect(kind("skill:fiori")).toBe("LOWER");
    expect(kind("skill:sd")).toBe("NEW");
    expect(p.find((x) => x.label === "Group Reporting")?.kind).toBe("OFF_CATALOG");
    expect(kind("exp:0")).toBe("UNCHANGED");
    expect(kind("cert:0")).toBe("UNCHANGED");
  });
  it("leaves LOWER and UNCHANGED unticked by default, everything else ticked", () => {
    const p = buildProposals(extraction({ skills: [{ name: "SAP Fiori", years: 1, evidence: "x" }, { name: "SAP SD", years: 3, evidence: "y" }] }), current, catalog, aliases);
    expect(p.find((x) => x.id === "skill:fiori")?.checked).toBe(false);
    expect(p.find((x) => x.id === "skill:sd")?.checked).toBe(true);
  });
  it("proposes everything as NEW for a new profile", () => {
    const p = buildProposals(extraction({ skills: [{ name: "ABAP", years: 6, evidence: "z" }] }), null, catalog, aliases);
    expect(p.every((x) => x.kind === "NEW" || x.kind === "OFF_CATALOG")).toBe(true);
  });
  it("detects changed dates on a known experience", () => {
    const p = buildProposals(
      extraction({ experiences: [{ title: "Consultante FI", client: "groupe kerlan", startDate: "2023-09", endDate: "2026-02", description: null, evidence: "e" }] }),
      current, catalog, aliases,
    );
    expect(p[1].kind).toBe("CHANGED");
    expect(p[1].detail).toBe("Dates précisées");
  });
});

describe("text extraction", () => {
  it("reads the PDF and DOCX fixtures and detects a LinkedIn export", async () => {
    const pdf = await extractText(readFileSync("tests/fixtures/cv/alice-martin-linkedin.pdf"), CV_MIMES.pdf);
    expect(pdf).toContain("Laboratoires Nordal");
    expect(detectSource(pdf)).toBe("LINKEDIN_PDF");
    const docx = await extractText(readFileSync("tests/fixtures/cv/camille-rousseau-cv.docx"), CV_MIMES.docx);
    expect(docx).toContain("Distribution Océane");
    expect(detectSource(docx)).toBe("CV");
  });
  it("refuses a PDF without a text layer", async () => {
    await expect(extractText(Buffer.from("%PDF-1.4\n%%EOF"), CV_MIMES.pdf)).rejects.toBeInstanceOf(ImportError);
    await expect(extractText(Buffer.from("pas un docx"), CV_MIMES.docx)).rejects.toBeInstanceOf(ImportError);
    await expect(extractText(Buffer.from("x"), "image/png")).rejects.toBeInstanceOf(ImportError);
  });
});

describe("fake LLM provider", () => {
  it("answers from the fixture matching the document, without network", async () => {
    resetFakeCallCount();
    const text = await extractText(readFileSync("tests/fixtures/cv/alice-martin-linkedin.pdf"), CV_MIMES.pdf);
    const r = await extract(CvExtraction, text, { prompt: cvPrompt([]), promptVersion: PROMPT_VERSION, fakeDefault: fakeCvDefault });
    expect(r.provider).toBe("fake");
    expect(r.data.experiences[0].client).toBe("Laboratoires Nordal");
    expect(r.data.skills.every((s) => s.evidence.length > 0)).toBe(true);
    expect(fakeCallCount()).toBe(1);
  });
  it("falls back to a deterministic reading for an unknown document", async () => {
    const r = await extract(CvExtraction, "Jean Exemple\nConsultant ABAP\nABAP depuis 2015", { prompt: cvPrompt([]), promptVersion: PROMPT_VERSION, fakeDefault: fakeCvDefault });
    expect(r.data.fullName).toBe("Jean Exemple");
    expect(r.data.skills.map((s) => s.name)).toContain("ABAP");
  });
});
