import { describe, expect, it } from "vitest";
import { companyKey, displayName, duplicateKey, enrichmentInput, mentionsSap } from "@/lib/market/normalize";
import { franceTravail, mapFranceTravail } from "@/lib/market/sources/france-travail";
import { adzuna } from "@/lib/market/sources/adzuna";
import { fakeJobDefault, JobEnrichment } from "@/lib/llm/prompts/job-enrich";
import { fakeSummaryDefault } from "@/lib/llm/prompts/signal-summary";
import { requirementsOf } from "@/lib/market/pipeline";
import { scoreSignal, type BenchConsultant } from "@/lib/market/scoring";
import { isoWeek } from "@/lib/market/digest";
import { extract, fakeCallCount } from "@/lib/llm";
import { JOB_PROMPT, PROMPT_VERSION } from "@/lib/llm/prompts/job-enrich";

const NOW = new Date("2026-12-18T05:00:00Z");
const Q = { keywords: "SAP", location: null, contractTypes: [] };
const all = async () => [...(await franceTravail.search(Q, new Date(0), NOW)), ...(await adzuna.search(Q, new Date(0), NOW))];
const read = (p: { title: string; companyRaw: string | null; location: string | null; contractType: string | null; description: string }) => fakeJobDefault(enrichmentInput(p));

describe("pre-filter and keys", () => {
  it("matches SAP as a word only", () => {
    expect(mentionsSap("Consultant SAP FI-CO", "")).toBe(true);
    expect(mentionsSap("Chef de projet", "migration S/4HANA")).toBe(true);
    expect(mentionsSap("Technicien", "véhicules des sapeurs-pompiers")).toBe(false);
  });
  it("normalises company names and keeps a readable display name", () => {
    expect(companyKey("GROUPE VERNAY")).toBe(companyKey("Groupe Vernay"));
    expect(companyKey("Kéranis Conseil SAS")).toBe(companyKey("KERANIS CONSEIL"));
    expect(displayName(["GROUPE VERNAY", "Groupe Vernay"])).toBe("Groupe Vernay");
    expect(displayName(["COOPERATIVE VAL D'OR"])).toBe("Cooperative Val d'Or");
  });
  it("gives the same duplicate key to one offer published on both sources", async () => {
    const offers = await all();
    const fiCo = offers.filter((o) => o.title.startsWith("Consultant SAP FI-CO"));
    expect(fiCo.map((o) => o.source).sort()).toEqual(["adzuna", "france_travail"]);
    expect(duplicateKey(fiCo[0])).toBe(duplicateKey(fiCo[1]));
    const sd = offers.find((o) => o.title.startsWith("Key user SAP SD"))!;
    expect(duplicateKey(sd)).not.toBe(duplicateKey(fiCo[0]));
  });
});

describe("sources (fixtures)", () => {
  it("maps a France Travail offer", () => {
    const p = mapFranceTravail({ id: "X1", intitule: "Consultant SAP", lieuTravail: { libelle: "69 - LYON 03" }, entreprise: { nom: "ACME" }, typeContratLibelle: "CDI", dateCreation: "2026-12-01T08:00:00.000Z", description: "…" });
    expect(p).toMatchObject({ source: "france_travail", externalId: "X1", location: "LYON 03", companyRaw: "ACME", contractType: "CDI" });
    expect(p.url).toContain("X1");
  });
  it("uses the fixtures without keys and re-dates them up to the day before the run", async () => {
    expect(franceTravail.mode()).toBe("fake");
    const offers = await all();
    expect(offers.length).toBeGreaterThanOrEqual(14);
    const later = new Date("2027-03-01T05:00:00Z");
    const moved = await franceTravail.search(Q, new Date(0), later);
    const newest = Math.max(...moved.map((o) => o.publishedAt!.getTime()));
    expect(new Date(newest).toISOString().slice(0, 10)).toBe("2027-02-28");
  });
});

describe("fake LLM reading of the offers", () => {
  it("reads an end client, its modules, project and start with evidence", async () => {
    const o = (await all()).find((x) => x.source === "france_travail" && x.title.startsWith("Consultant SAP FI-CO"))!;
    const e = JobEnrichment.parse(read(o));
    expect(e.relevant.value).toBe(true);
    expect(e.posterType.value).toBe("END_CLIENT");
    expect(e.skills.map((s) => s.name)).toEqual(["SAP FI-CO", "SAP SD"]);
    expect(e.projectType.value).toBe("S4_MIGRATION");
    expect(e.startDate.value).toBe("2027-01");
    const offerText = `${o.title}. ${o.contractType}. ${o.description}`;
    for (const f of [e.posterType, e.projectType, e.startDate, e.contractType]) expect(f.evidence && offerText.includes(f.evidence.slice(0, 20))).toBeTruthy();
  });
  it("tells intermediaries apart and keeps the named end client", async () => {
    const offers = await all();
    const ccm = read(offers.find((x) => x.title.includes("CCM"))!);
    expect(ccm.posterType.value).toBe("IT_SERVICES");
    expect(ccm.endClient.value).toBe("Laboratoires Orsel");
    const agency = read(offers.find((x) => x.companyRaw === "Talentis Recrutement")!);
    expect(agency.posterType.value).toBe("RECRUITMENT_AGENCY");
    expect(agency.endClient.value).toBeNull();
  });
  it("says an accountant who knows SAP is not an SAP job", async () => {
    const e = read((await all()).find((x) => x.title.startsWith("Comptable"))!);
    expect(e.relevant.value).toBe(false);
  });
  it("counts its calls (the pipeline asserts zero calls on a second run)", async () => {
    const before = fakeCallCount();
    await extract(JobEnrichment, "Titre : Consultant SAP SD\nEntreprise : X\nLieu : Y\nContrat : CDI\n\nConsultant SAP SD.", { prompt: JOB_PROMPT, promptVersion: PROMPT_VERSION, fakeDefault: fakeJobDefault });
    expect(fakeCallCount()).toBe(before + 1);
  });
  it("writes a one-line summary from the grouped readings", () => {
    const r = fakeSummaryDefault(JSON.stringify({ company: "Groupe Vernay", kind: "END_CLIENT", endClients: [], offers: [
      { title: "a", modules: ["SAP FI-CO", "SAP SD"], projectType: "S4_MIGRATION", startDate: "2027-01", evidence: "migration vers S/4HANA" },
      { title: "b", modules: ["SAP SD"], projectType: "S4_MIGRATION", startDate: "2027-01", evidence: null },
    ] }));
    expect(r.summary).toBe("Groupe Vernay recrute 2 profils SAP (FI-CO et SD) pour une migration S/4HANA qui démarre en janvier 2027.");
  });
});

describe("skills and score", () => {
  const catalog = [{ id: "fi", name: "S/4HANA Finance (FI)" }, { id: "sd", name: "S/4HANA SD (ventes)" }, { id: "pm", name: "Gestion de projet SAP" }];
  const aliases = [{ alias: "sap fi-co", skillId: "fi" }, { alias: "sap sd", skillId: "sd" }];
  const e = (skills: [string, number][]) => ({ skills: skills.map(([name, level]) => ({ name, level, evidence: "" })) }) as unknown as JobEnrichment;
  it("maps extracted skills to the catalogue, highest level wins, unknown ones kept aside", () => {
    const r = requirementsOf([e([["SAP FI-CO", 3], ["SAP SD", 2]]), e([["SAP SD", 3], ["SAP CCM", 2]])], catalog, aliases);
    expect(r.requirements).toEqual([{ skillId: "fi", levelRequired: 3, headcount: 1 }, { skillId: "sd", levelRequired: 3, headcount: 1 }]);
    expect(r.unmapped).toEqual(["SAP CCM"]);
  });
  const bench: BenchConsultant[] = [
    { id: "a", name: "Alice", levels: new Map([["fi", 4], ["pm", 4]]), staffings: [{ startDate: new Date("2026-11-01"), endDate: new Date("2027-01-31"), allocation: 100 }] },
    { id: "b", name: "Bob", levels: new Map([["sd", 3]]), staffings: [] },
  ];
  const base = { requirements: [{ skillId: "fi", levelRequired: 3, headcount: 1 }], bench, start: new Date("2027-02-01T00:00:00Z"), lastSeenAt: new Date("2026-12-17T00:00:00Z"), today: NOW };
  it("scores an end client with a fitting consultant free at start, and explains it", () => {
    const r = scoreSignal({ ...base, kind: "END_CLIENT", posterTypes: ["END_CLIENT"], accountStatus: "CLIENT" });
    expect(r.breakdown.map((p) => p.points)).toEqual([40, 25, 15, 10, 10]);
    expect(r.score).toBe(100);
    expect(r.compatible.map((c) => c.name)).toEqual(["Alice"]);
  });
  it("ranks an intermediary and a busy bench lower", () => {
    const r = scoreSignal({ ...base, start: new Date("2027-01-01T00:00:00Z"), kind: "INTERMEDIARY", posterTypes: ["RECRUITMENT_AGENCY"], accountStatus: null });
    expect(r.breakdown.find((p) => p.key === "availability")!.points).toBe(15); // Alice is free from February
    expect(r.breakdown.find((p) => p.key === "poster")!.points).toBe(5);
    expect(r.score).toBeLessThan(80);
  });
  it("labels the digest week", () => expect(isoWeek(new Date("2027-01-04T00:00:00Z"))).toBe("2027-W01"));
});
