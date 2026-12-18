import { describe, expect, it } from "vitest";
import { departmentOf } from "@/lib/market/geo";
import { isJunkCompany, knownIntermediary, posterTypeOf } from "@/lib/market/intermediaries";
import { assignMissions, jaccard, shingles, type MissionInput } from "@/lib/market/mission";
import { candidatesFor, directMatch, pickWebMissions, MAX_CANDIDATES, type PostingView } from "@/lib/market/end-client";
import { cleanWebGuess } from "@/lib/market/web-search";
import { fakeCluesDefault, toClues } from "@/lib/llm/prompts/job-clues";
import { meetsTargets, runEndClientEval } from "@/lib/market/end-client-eval";

const d = (s: string) => new Date(`${s}T09:00:00Z`);
const view = (o: Partial<PostingView> & { id: string }): PostingView => ({
  company: null, posterType: "IT_SERVICES", date: d("2026-12-10"), department: null, modules: [], start: null, projectType: null,
  missionKey: o.id, title: "Consultant SAP", text: "Consultant SAP", url: `https://x.test/${o.id}`, endClient: null, clues: null, ...o,
});
const clues = (o: Partial<NonNullable<PostingView["clues"]>> = {}): NonNullable<PostingView["clues"]> => ({
  sector: { value: null, nafSection: null, evidence: null }, companySize: { value: null, evidence: null },
  site: { city: null, department: null, name: null, evidence: null }, descriptors: [], program: { value: null, evidence: null }, stack: [], ...o,
});

describe("department of a location", () => {
  it.each([
    ["69 - LYON 03", "69"], ["Lyon, Rhône", "69"], ["La Défense", "92"], ["8ème Arrondissement", "75"],
    ["Ille-et-Vilaine", "35"], ["Marseille, Bouches-du-Rhône", "13"], ["75009 Paris", "75"], ["Télétravail", null], [null, null],
  ])("%s → %s", (loc, dep) => expect(departmentOf(loc)).toBe(dep));
});

describe("intermediaries and junk names", () => {
  it("recognises platforms, umbrella companies, agencies and IT services firms", () => {
    expect(knownIntermediary("Collective.work")).toBe("PLATFORM");
    expect(knownIntermediary("FREELANCE.COM")).toBe("PLATFORM");
    expect(knownIntermediary("Hexa Portage")).toBe("UMBRELLA");
    expect(knownIntermediary("Michael Page")).toBe("RECRUITMENT_AGENCY");
    expect(knownIntermediary("Kéranis Conseil")).toBe("IT_SERVICES");
    expect(knownIntermediary("Conseil départemental du Rhône")).toBeNull();
    expect(knownIntermediary("Groupe Vernay")).toBeNull();
  });
  it("the list wins over the model's reading", () => {
    expect(posterTypeOf("Freelance.com", "END_CLIENT")).toBe("PLATFORM");
    expect(posterTypeOf("Groupe Vernay", "END_CLIENT")).toBe("END_CLIENT");
  });
  it("never takes a contract type or a placeholder for a company", () => {
    for (const n of ["Stage", "CDI", "Freelance", "Confidentiel", "non précisé", "", null]) expect(isJunkCompany(n)).toBe(true);
    expect(isJunkCompany("Groupe Vernay")).toBe(false);
  });
});

describe("mission grouping", () => {
  const m = (o: Partial<MissionInput> & { id: string }): MissionInput => ({ text: "", date: d("2026-12-10"), department: null, modules: [], start: null, projectType: null, missionKey: null, ...o });
  const long = "mission SAP SuccessFactors Employee Central déploiement sur l'ensemble du groupe reprise des données RH paramétrage des processus d'embauche et de mobilité démarrage mars 2027";
  it("groups near-identical texts and keeps an existing key", () => {
    expect(jaccard(shingles(`Pour Altimea : ${long}`), shingles(`Freelance : ${long}`))).toBeGreaterThan(0.5);
    const keys = assignMissions([m({ id: "a", text: `Pour Altimea : ${long}`, missionKey: "m_old" }), m({ id: "b", text: `Freelance : ${long}` }), m({ id: "c", text: "Développeur ABAP à Lille" })]);
    expect(keys.get("a")).toBe("m_old");
    expect(keys.get("b")).toBe("m_old");
    expect(keys.get("c")).not.toBe("m_old");
  });
  it("groups by structure: department, two modules, start month and project type", () => {
    const base = { department: "44", modules: ["sd", "mm"], start: "2027-05", projectType: "S4_MIGRATION" };
    const keys = assignMissions([m({ id: "a", text: "x", ...base }), m({ id: "b", text: "y", ...base }), m({ id: "c", text: "z", ...base, start: "2027-07" })]);
    expect(keys.get("a")).toBe(keys.get("b"));
    expect(keys.get("c")).not.toBe(keys.get("a"));
  });
  it("does not group offers more than 45 days apart", () => {
    const keys = assignMissions([m({ id: "a", text: long }), m({ id: "b", text: long, date: d("2027-02-10") })]);
    expect(keys.get("a")).not.toBe(keys.get("b"));
  });
});

describe("candidates", () => {
  const client = view({ id: "q", company: "Transports Garnier", posterType: "END_CLIENT", department: "44", modules: ["sd", "mm"], start: "2027-05", projectType: "S4_MIGRATION", missionKey: "q", title: "SAP SD MM" });
  const esn = view({ id: "p", company: "Keyvia Consulting", department: "44", modules: ["sd", "mm"], start: "2027-05", projectType: "S4_MIGRATION", missionKey: "p" });

  it("scores a client's own offer: department, modules, start, project", () => {
    expect(directMatch(esn, client)!.score).toBe(80);
    // place and modules alone are too common
    expect(directMatch({ ...esn, start: "2027-09", projectType: "RUN_AMS" }, client)).toBeNull();
  });
  it("merges methods, adds the CRM bonus, caps at 95", async () => {
    const named = { ...esn, endClient: { value: "Transports Garnier", evidence: "notre client Transports Garnier" } };
    const c = await candidatesFor(named, { postings: [named, client], accounts: [{ id: "acc", name: "TRANSPORTS GARNIER", siren: null }] });
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ accountId: "acc", score: 95, method: "NAMED", methods: ["NAMED", "DIRECT_MATCH"] });
  });
  it("never proposes the intermediary, another intermediary or a junk name", async () => {
    const other = view({ id: "o", company: "Orbis Conseil" });
    const p = { ...esn, endClient: { value: "Orbis Conseil", evidence: "x" } };
    expect(await candidatesFor(p, { postings: [p, other], accounts: [] })).toEqual([]);
    expect(await candidatesFor({ ...esn, endClient: { value: "Stage", evidence: "x" } }, { postings: [], accounts: [] })).toEqual([]);
    expect(await candidatesFor({ ...esn, endClient: { value: "Freelance.com", evidence: "x" } }, { postings: [], accounts: [] })).toEqual([]);
  });
  it("keeps at most three candidates of 40 or more, and drops rejected ones", async () => {
    const clients = ["A", "B", "C", "D"].map((n, i) => view({ id: `c${i}`, company: `Client ${n}`, posterType: "END_CLIENT", department: "44", modules: ["sd"], start: "2027-05", projectType: i < 2 ? "S4_MIGRATION" : null, missionKey: `c${i}` }));
    const p = { ...esn, modules: ["sd"] };
    const all = await candidatesFor(p, { postings: [p, ...clients], accounts: [] });
    expect(all.length).toBeLessThanOrEqual(MAX_CANDIDATES);
    expect(all.every((c) => c.score >= 40)).toBe(true);
    const rejected = new Set([`${p.missionKey}|client a`]);
    expect((await candidatesFor(p, { postings: [p, ...clients], accounts: [], rejected })).some((c) => c.companyName === "Client A")).toBe(false);
  });
  it("caps two equally likely client offers below the display threshold", async () => {
    const other = { ...client, id: "q2", company: "Fret Atlantique", missionKey: "q2" };
    const c = await candidatesFor(esn, { postings: [esn, client, other], accounts: [] });
    expect(c.map((x) => x.score)).toEqual([60, 60]);
  });
  it("uses the directory only when it returns three companies or fewer", async () => {
    const p = { ...esn, clues: clues({ sector: { value: "industrie", nafSection: "C", evidence: "x" }, companySize: { value: "GE", evidence: "x" } }) };
    const co = (n: string) => ({ siren: n, siret: null, name: `Société ${n}`, legalForm: null, address: null, city: null });
    const one = await candidatesFor(p, { postings: [p], accounts: [], directory: async () => ({ total: 1, results: [co("1")] }) });
    expect(one[0]).toMatchObject({ method: "DIRECTORY", score: 60, siren: "1" });
    const many = await candidatesFor(p, { postings: [p], accounts: [], directory: async () => ({ total: 12, results: [co("1"), co("2")] }) });
    expect(many).toEqual([]);
  });
  it("takes web answers for the mission", async () => {
    const web = new Map([["p", { companies: [{ name: "Groupe Delta", url: "https://delta.test", quote: "Delta lance son programme S/4HANA à Nantes" }] }]]);
    const c = await candidatesFor(esn, { postings: [esn], accounts: [], web });
    expect(c[0]).toMatchObject({ companyName: "Groupe Delta", method: "WEB", score: 80 });
  });
});

describe("web search", () => {
  const p = (id: string, n: number) => ({ score: 0, posting: view({ id, clues: clues({ sector: { value: "x", nafSection: null, evidence: null }, companySize: { value: n > 1 ? "GE" : null, evidence: null } }) }) });
  it("only for missions without a strong candidate and with two clues, within the cap", () => {
    const best = new Map([["a", p("a", 2)], ["b", p("b", 2)], ["c", p("c", 1)], ["d", { ...p("d", 2), score: 85 }]]);
    expect(pickWebMissions(best, 10).sort()).toEqual(["a", "b"]);
    expect(pickWebMissions(best, 1)).toHaveLength(1);
    expect(pickWebMissions(best, 0)).toEqual([]);
  });
  it("drops answers without a source URL or quote", () => {
    const g = cleanWebGuess({ companies: [{ name: "A", url: "https://a.test", quote: "A ouvre une usine à Lyon" }, { name: "B", url: "", quote: "B" }, { name: "C", url: "ftp://c", quote: "long enough quote" }] });
    expect(g.companies.map((c) => c.name)).toEqual(["A"]);
  });
});

describe("clues (fake reader)", () => {
  it("reads sector, size, site and programme", () => {
    const c = toClues(fakeCluesDefault("Titre : Consultant SAP FI-CO\nEntreprise : Nexalis Consulting\nLieu : Lyon\nContrat : non précisé\n\nPour un grand groupe industriel lyonnais, programme Phoenix de migration S/4HANA."));
    expect(c).toMatchObject({ sector: { value: "industrie", nafSection: "C" }, companySize: { value: "GE" }, site: { department: "69" }, program: { value: "programme Phoenix" } });
  });
});

describe("evaluation set", () => {
  it("meets the WO-007 targets", async () => {
    const r = await runEndClientEval();
    expect(meetsTargets(r)).toBe(true);
  });
});
