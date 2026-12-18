import { describe, expect, it } from "vitest";
import { OPT_OUT, SECTIONS, citedEvidence, sentencesOf, stripMarkers, validateSection } from "@/lib/agent/sections";
import { allowedDomains, urlAllowed } from "@/lib/agent/allow";
import { costEur, LIMITS } from "@/lib/agent/runtime";
import { TOOLS } from "@/lib/agent/tools";

const known = new Set(["cmev1", "cmev2"]);

describe("sourcing rule", () => {
  it("every factual sentence carries a source or the « hypothèse » tag", () => {
    expect(validateSection("summary", "Le groupe migre vers S/4HANA en 2027 [#cmev1].\nIl recrute deux consultants MM [crm].", known)).toEqual([]);
    const bad = validateSection("summary", "Le groupe migre vers S/4HANA en 2027 [#cmev1]. Le budget dépasse deux millions d'euros cette année.", known);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toContain("Phrase sans source");
    expect(validateSection("need", "Un renfort sera nécessaire au second semestre [hypothèse].", known)).toEqual([]);
  });
  it("refuses an evidence id that is not the account's", () => expect(validateSection("picture", "ECC 6.0 en place depuis longtemps [#cmzzz].", known)[0]).toContain("Source inconnue"));
  it("questions and plan need no sources; drafts need a real evidence and the opt-out sentence", () => {
    expect(validateSection("questions", "- Où en est votre projet S/4HANA aujourd'hui ?", known)).toEqual([]);
    expect(validateSection("drafts", `Bonjour, nous avons vu votre appel d'offres [#cmev2]. ${OPT_OUT}`, known)).toEqual([]);
    expect(validateSection("drafts", "Bonjour, parlons de votre projet SAP cette semaine.", known)).toHaveLength(2);
    expect(validateSection("drafts", "Aucun brouillon : cette entreprise figure sur la liste d'opposition (demande du 12/12).", known)).toEqual([]);
  });
  it("headings, labels and short fragments are not sentences", () => {
    expect(sentencesOf("E-mail :\n- Bonjour\n# Titre\nLe groupe recrute deux consultants SAP. Il migre en 2027 vers S/4HANA.")).toEqual(["Le groupe recrute deux consultants SAP.", "Il migre en 2027 vers S/4HANA."]);
  });
  it("lists cited evidence and strips markers for copying", () => {
    expect(citedEvidence("a [#cmev1] b [#cmev2] c [#cmev1]")).toEqual(["cmev1", "cmev2"]);
    expect(stripMarkers("Votre appel d'offres [#cmev2] nous intéresse [hypothèse].")).toBe("Votre appel d'offres nous intéresse.");
  });
  it("nine sections in the WO's order", () => expect(SECTIONS.map((s) => s.key)).toEqual(["summary", "picture", "need", "angle", "contacts", "competition", "questions", "plan", "drafts"]));
});

describe("read_url allow-list", () => {
  const domains = allowedDomains(["https://www.lemagit.fr/rss/ContentSyndication.xml"], "https://www.energies-du-sud.example");
  it("allows official sources, the radar's press and the company's site", () => {
    expect(urlAllowed("https://www.boamp.fr/pages/avis/?q=idweb:26-1", domains).ok).toBe(true);
    expect(urlAllowed("https://www.lemagit.fr/actualites/123", domains).ok).toBe(true);
    expect(urlAllowed("https://careers.energies-du-sud.example/sap", domains).ok).toBe(true);
  });
  it("refuses any other domain, and non-http schemes", () => {
    const r = urlAllowed("https://www.example-blog.test/article", domains);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toContain("Domaine non autorisé");
    expect(urlAllowed("file:///etc/passwd", domains).ok).toBe(false);
    expect(urlAllowed("https://boamp.fr.evil.test/x", domains).ok).toBe(false);
  });
});

describe("runtime", () => {
  it("hard limits", () => expect(LIMITS.toolCalls).toBe(25));
  it("cost from token prices, 0 without prices", () => {
    delete process.env.LLM_PRICE_INPUT_PER_MTOK;
    expect(costEur(1_000_000, 1_000_000)).toBe(0);
    process.env.LLM_PRICE_INPUT_PER_MTOK = "1";
    process.env.LLM_PRICE_OUTPUT_PER_MTOK = "5";
    expect(costEur(1_000_000, 1_000_000)).toBeCloseTo(5.52, 2);
    delete process.env.LLM_PRICE_INPUT_PER_MTOK;
    delete process.env.LLM_PRICE_OUTPUT_PER_MTOK;
  });
  it("every tool has a JSON schema the API accepts (object at the root)", async () => {
    const { z } = await import("zod");
    for (const t of TOOLS) expect(z.toJSONSchema(t.input, { target: "draft-7" })).toMatchObject({ type: "object" });
  });
});
