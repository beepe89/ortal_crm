// Evaluation of the end-client guesses (WO-007 §8) on tests/fixtures/jobs/end-client/: no database, no network
// (fake LLM and directory fixtures) unless EVAL_LIVE=1 with an API key. Used by `npm run eval:end-client` and a test.
import { readFileSync } from "node:fs";
import path from "node:path";
import { extract } from "@/lib/llm";
import { JobEnrichment, JOB_PROMPT, PROMPT_VERSION, fakeJobDefault } from "@/lib/llm/prompts/job-enrich";
import { mapCompany, type CompanySearch } from "@/lib/companies";
import { companyKey, enrichmentInput } from "@/lib/market/normalize";
import { posterTypeOf, isIntermediary } from "@/lib/market/intermediaries";
import { assignMissions } from "@/lib/market/mission";
import { candidatesFor, postingView, SHOW_SCORE, type Candidate, type PostingView } from "@/lib/market/end-client";

export type EvalPosting = { id: string; company: string; title: string; location: string; date: string; description: string };
export type EvalRow = { id: string; company: string; expected: string | null; got: Candidate[] };
export type EvalResult = { rows: EvalRow[]; hit1: number; hit3: number; wrongTop: number; silence: number; total: number; vague: number };

const dir = () => path.join(process.cwd(), "tests", "fixtures", "jobs", "end-client");

export async function runEndClientEval(): Promise<EvalResult> {
  const postings = JSON.parse(readFileSync(path.join(dir(), "postings.json"), "utf8")) as EvalPosting[];
  const expected = JSON.parse(readFileSync(path.join(dir(), "expected.json"), "utf8")) as Record<string, string | null>;
  const accounts = JSON.parse(readFileSync(path.join(dir(), "accounts.json"), "utf8")) as { id: string; name: string; siren: string | null }[];
  // the set's own directory, so it never depends on the app's fixtures or the network
  const companies = (JSON.parse(readFileSync(path.join(dir(), "companies.json"), "utf8")).results ?? []) as Parameters<typeof mapCompany>[0][];
  const directory = async (f: CompanySearch) => {
    const hits = companies.filter((r) => r.section_activite_principale === f.section && r.siege?.departement === f.department && r.categorie_entreprise === f.category);
    return { total: hits.length, results: hits.slice(0, 5).map(mapCompany) };
  };

  const views: PostingView[] = [];
  for (const p of postings) {
    const raw = { title: p.title, companyRaw: p.company, location: p.location, contractType: null, description: p.description };
    const r = await extract(JobEnrichment, enrichmentInput(raw), { prompt: JOB_PROMPT, promptVersion: PROMPT_VERSION, fakeDefault: fakeJobDefault });
    const v = postingView({
      id: p.id, companyRaw: p.company, posterType: posterTypeOf(p.company, r.data.posterType.value), publishedAt: new Date(p.date), fetchedAt: new Date(p.date),
      location: p.location, title: p.title, description: p.description, url: `https://example.test/${p.id}`, missionKey: null, enrichment: r.data as never,
    });
    if (v) views.push(v);
  }
  const keys = assignMissions(views.map((v) => ({ id: v.id, text: v.text, date: v.date, department: v.department, modules: v.modules, start: v.start, projectType: v.projectType, missionKey: null })));
  for (const v of views) v.missionKey = keys.get(v.id)!;

  const rows: EvalRow[] = [];
  for (const id of Object.keys(expected)) {
    const v = views.find((x) => x.id === id);
    const got = v && isIntermediary(v.posterType) ? await candidatesFor(v, { postings: views, accounts, directory }) : [];
    rows.push({ id, company: postings.find((p) => p.id === id)?.company ?? "?", expected: expected[id], got });
  }
  const named = rows.filter((r) => r.expected);
  const vague = rows.filter((r) => !r.expected);
  const is = (c: Candidate | undefined, name: string | null) => !!c && !!name && companyKey(c.companyName) === companyKey(name);
  const hit1 = named.filter((r) => is(r.got[0], r.expected)).length;
  const hit3 = named.filter((r) => r.got.some((c) => is(c, r.expected))).length;
  const wrongTop = rows.filter((r) => r.got[0] && r.got[0].score >= SHOW_SCORE && !is(r.got[0], r.expected)).length;
  const silence = vague.filter((r) => r.got.length === 0).length;
  return {
    rows,
    hit1: named.length ? hit1 / named.length : 1,
    hit3: named.length ? hit3 / named.length : 1,
    wrongTop: rows.length ? wrongTop / rows.length : 0,
    silence: vague.length ? silence / vague.length : 1,
    total: rows.length,
    vague: vague.length,
  };
}

export function formatEval(r: EvalResult): string {
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const lines = r.rows.map((x) => {
    const top = x.got.map((c) => `${c.companyName} ${c.score} (${c.methods.join("+")})`).join(" | ") || "—";
    const ok = x.expected ? x.got.some((c) => companyKey(c.companyName) === companyKey(x.expected!)) : x.got.length === 0;
    return `${ok ? "OK  " : "MISS"} ${x.id.padEnd(4)} ${x.company.padEnd(24)} attendu: ${(x.expected ?? "rien").padEnd(22)} proposé: ${top}`;
  });
  return [
    ...lines,
    "",
    `postings évalués : ${r.total} (dont ${r.vague} vagues ou pièges sans réponse)`,
    `hit@1 ${pct(r.hit1)} · hit@3 ${pct(r.hit3)} (cible ≥ 80 %) · wrong-top ${pct(r.wrongTop)} (cible ≤ 5 %) · silence sur les vagues ${pct(r.silence)} (cible 100 %)`,
  ].join("\n");
}

export const meetsTargets = (r: EvalResult) => r.hit3 >= 0.8 && r.wrongTop <= 0.05 && r.silence === 1;
