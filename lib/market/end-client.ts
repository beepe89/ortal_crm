// End client behind intermediary offers (WO-007 §4–6). The candidate generation is pure (candidatesFor), so
// the evaluation script and the tests run it without a database; runEndClient() is the pipeline step.
import type { EndClientMethod, PosterType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { searchCompanies, type Company, type CompanySearch } from "@/lib/companies";
import { JobEnrichment } from "@/lib/llm/prompts/job-enrich";
import { companyKey, displayName } from "@/lib/market/normalize";
import { departmentOf } from "@/lib/market/geo";
import { isIntermediary, isJunkCompany, knownIntermediary, posterTypeOf } from "@/lib/market/intermediaries";
import { assignMissions } from "@/lib/market/mission";
import { searchEndClient, webSearchCap, webSearchEnabled, type WebGuess } from "@/lib/market/web-search";

const DAY = 86_400_000;
export const END_CLIENT_WINDOW_DAYS = 60;
export const MIN_SCORE = 40;
export const MAX_CANDIDATES = 3;
export const SCORE_CAP = 95;
export const SHOW_SCORE = 70; // list chip and « Client final identifié » filter
const WEB_TRIGGER = 60; // web search only when no candidate reaches this

export const METHOD_LABELS: Record<EndClientMethod, string> = {
  NAMED: "Nommé dans l'offre",
  SIBLING: "Même mission ailleurs",
  DIRECT_MATCH: "Offre du client",
  DIRECTORY: "Annuaire",
  WEB: "Recherche web",
};

type Clues = NonNullable<JobEnrichment["clues"]>;
export type Evidence = { kind: EndClientMethod | "ACCOUNT"; text: string; postingId?: string; url?: string };

export type PostingView = {
  id: string;
  company: string | null;
  posterType: PosterType;
  date: Date;
  department: string | null;
  modules: string[];
  start: string | null;
  projectType: string | null;
  missionKey: string | null;
  title: string;
  text: string;
  url: string;
  endClient: { value: string; evidence: string | null } | null;
  clues: Clues | null;
};

export type Candidate = {
  companyName: string;
  nameKey: string;
  siren: string | null;
  accountId: string | null;
  score: number;
  method: EndClientMethod;
  methods: EndClientMethod[];
  evidence: Evidence[];
};

export type EndClientContext = {
  postings: PostingView[]; // relevant postings of the window, all kinds, with mission keys
  accounts: { id: string; name: string; siren: string | null }[];
  directory?: (s: CompanySearch) => Promise<{ total: number; results: Company[] }>;
  rejected?: Set<string>; // `${missionKey}|${nameKey}`
  web?: Map<string, WebGuess>; // by mission key
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const shortDate = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" });
const monthsApart = (a: string, b: string) => {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return Math.abs((ya - yb) * 12 + (ma - mb));
};
const normModule = (s: string) => fold(s).replace(/^sap\s+/, "").replace(/^s\/?4\s?hana\s+/, "").replace(/[^a-z0-9]+/g, "");

export const isEndClientPosting = (p: Pick<PostingView, "posterType" | "company">) => !isIntermediary(p.posterType) && !knownIntermediary(p.company);

/** Builds the view of an enriched posting; null when the reading is not relevant. */
export function postingView(p: {
  id: string; companyRaw: string | null; posterType: PosterType | null; publishedAt: Date | null; fetchedAt: Date; location: string | null;
  title: string; description: string; url: string; missionKey: string | null; enrichment: Prisma.JsonValue;
}): PostingView | null {
  const r = JobEnrichment.safeParse(p.enrichment);
  if (!r.success || r.data.relevant.value !== true) return null;
  const e = r.data;
  const clues = e.clues ?? null;
  return {
    id: p.id,
    company: p.companyRaw,
    posterType: posterTypeOf(p.companyRaw, p.posterType ?? e.posterType.value),
    date: p.publishedAt ?? p.fetchedAt,
    department: clues?.site.department?.trim().toUpperCase().padStart(2, "0") || departmentOf(p.location) || departmentOf(clues?.site.city),
    modules: [...new Set(e.skills.map((s) => normModule(s.name)).filter(Boolean))],
    start: e.startDate.value && /^\d{4}-\d{2}$/.test(e.startDate.value) ? e.startDate.value : null,
    projectType: e.projectType.value,
    missionKey: p.missionKey,
    title: p.title,
    text: `${p.title}\n${p.description}`,
    url: p.url,
    endClient: e.endClient.value ? { value: e.endClient.value, evidence: e.endClient.evidence } : null,
    clues,
  };
}

/** Number of usable clues (sector, site, size, descriptors, programme) — the web search needs two. */
export function clueCount(c: Clues | null): number {
  if (!c) return 0;
  return [c.sector.value, c.site.city || c.site.department || c.site.name, c.companySize.value, c.descriptors.length ? "d" : null, c.program.value].filter(Boolean).length;
}

/** Score of an end-client posting as the client behind an intermediary posting, with the reasons. */
export function directMatch(p: PostingView, q: PostingView): { score: number; reasons: string[] } | null {
  const reasons: string[] = [];
  let score = 0;
  const sameDept = !!p.department && p.department === q.department;
  if (sameDept) { score += 25; reasons.push(`même département (${p.department})`); }
  const a = new Set(p.modules), b = new Set(q.modules);
  const inter = [...a].filter((m) => b.has(m)).length;
  const union = new Set([...a, ...b]).size;
  if (inter) { score += Math.round((inter / union) * 30); reasons.push(`${inter} module${inter > 1 ? "s" : ""} en commun`); }
  if (p.start && q.start && monthsApart(p.start, q.start) <= 1) { score += 15; reasons.push("même démarrage"); }
  if (p.projectType && p.projectType !== "OTHER" && p.projectType === q.projectType) { score += 10; reasons.push("même type de projet"); }
  const qText = fold(q.text);
  const shared = [p.clues?.program.value, ...(p.clues?.descriptors.map((d) => d.value) ?? [])]
    .filter((x): x is string => !!x && x.length >= 6)
    .find((x) => qText.includes(fold(x)));
  if (shared) { score += 20; reasons.push(`« ${shared} » dans les deux offres`); }
  // a match needs a common module, a place or a shared phrase, and something about the project itself
  // (same start, same project type or a shared phrase): place and module alone are too common
  const startMatch = reasons.includes("même démarrage"), projectMatch = reasons.includes("même type de projet");
  if (!inter || (!sameDept && !shared) || (!startMatch && !projectMatch && !shared)) return null;
  return { score: Math.min(90, score), reasons };
}

function excluded(name: string, p: PostingView, ctx: EndClientContext): boolean {
  if (isJunkCompany(name) || knownIntermediary(name)) return true;
  const k = companyKey(name);
  if (p.company && companyKey(p.company) === k) return true;
  return ctx.postings.some((o) => isIntermediary(o.posterType) && o.company && companyKey(o.company) === k);
}

/** Up to three probable end clients of one intermediary posting, best first, each scoring at least 40. */
export async function candidatesFor(p: PostingView, ctx: EndClientContext): Promise<Candidate[]> {
  type Raw = { name: string; siren: string | null; score: number; method: EndClientMethod; evidence: Evidence };
  const raw: Raw[] = [];
  const add = (r: Raw) => { if (!excluded(r.name, p, ctx)) raw.push(r); };

  // NAMED: the offer names its client
  if (p.endClient) add({ name: p.endClient.value, siren: null, score: 95, method: "NAMED", evidence: { kind: "NAMED", text: p.endClient.evidence ?? p.endClient.value, postingId: p.id } });

  // SIBLING: another posting of the same mission is the client's own, or names it
  const siblings = p.missionKey ? ctx.postings.filter((o) => o.id !== p.id && o.missionKey === p.missionKey) : [];
  for (const o of siblings) {
    if (isEndClientPosting(o) && o.company) {
      add({ name: o.company, siren: null, score: 85, method: "SIBLING", evidence: { kind: "SIBLING", text: `Même mission publiée en direct par ${o.company} le ${shortDate(o.date)} : « ${o.title} »`, postingId: o.id, url: o.url } });
    } else if (o.endClient) {
      add({ name: o.endClient.value, siren: null, score: 85, method: "SIBLING", evidence: { kind: "SIBLING", text: `${o.company ?? "Un autre intermédiaire"} nomme le client pour la même mission : « ${o.endClient.evidence ?? o.endClient.value} »`, postingId: o.id, url: o.url } });
    }
  }

  // DIRECT_MATCH: an end client's own posting of the last 60 days that looks like this one
  const siblingIds = new Set(siblings.map((o) => o.id));
  for (const q of ctx.postings) {
    if (q.id === p.id || siblingIds.has(q.id) || !isEndClientPosting(q) || !q.company) continue;
    if (Math.abs(q.date.getTime() - p.date.getTime()) > END_CLIENT_WINDOW_DAYS * DAY) continue;
    const m = directMatch(p, q);
    if (m && m.score >= MIN_SCORE) add({ name: q.company, siren: null, score: m.score, method: "DIRECT_MATCH", evidence: { kind: "DIRECT_MATCH", text: `Offre de ${q.company} du ${shortDate(q.date)} (« ${q.title} ») : ${m.reasons.join(", ")}`, postingId: q.id, url: q.url } });
  }

  // ambiguity: two client offers resembling this one about as well → neither is a strong guess
  const direct = raw.filter((r) => r.method === "DIRECT_MATCH").sort((a, b) => b.score - a.score);
  const distinct = [...new Map(direct.map((r) => [companyKey(r.name), r])).values()];
  if (distinct.length >= 2 && distinct[0].score - distinct[1].score <= 10) {
    const top = distinct[0].score;
    for (const r of direct) if (r.score >= top - 10) {
      r.score = Math.min(r.score, 60);
      r.evidence.text += " (plusieurs clients possibles)";
    }
  }

  // DIRECTORY: only a short list of companies of that sector, size and department
  const c = p.clues;
  const section = c?.sector.nafSection?.trim().toUpperCase();
  const size = c?.companySize.value;
  if (ctx.directory && section && /^[A-U]$/.test(section) && p.department && size && size !== "TPE") {
    try {
      const found = await ctx.directory({ q: "", section, department: p.department, category: size });
      if (found.total >= 1 && found.total <= 3) {
        const base = [60, 50, 45][found.total - 1];
        for (const co of found.results.slice(0, 3)) {
          add({ name: co.name, siren: co.siren, score: base, method: "DIRECTORY", evidence: { kind: "DIRECTORY", text: `Annuaire : ${found.total === 1 ? "seule entreprise" : `une des ${found.total} entreprises`} ${size} du secteur « ${c!.sector.value ?? section} » (section ${section}) dans le ${p.department}${co.city ? `, siège à ${co.city}` : ""}` } });
        }
      }
    } catch {
      // directory unavailable: no candidate from it
    }
  }

  // WEB: answers of the web search for this mission
  const web = p.missionKey ? ctx.web?.get(p.missionKey) : undefined;
  web?.companies.forEach((w, i) => add({ name: w.name, siren: null, score: 80 - 10 * i, method: "WEB", evidence: { kind: "WEB", text: w.quote, url: w.url } }));

  // merge by SIREN or normalised name: best method sets the base, each further method adds 5
  const merged: { names: string[]; siren: string | null; keys: Set<string>; items: Raw[] }[] = [];
  for (const r of raw) {
    const k = companyKey(r.name);
    const m = merged.find((x) => x.keys.has(k) || (!!r.siren && x.siren === r.siren));
    if (m) { m.items.push(r); m.names.push(r.name); m.keys.add(k); m.siren ??= r.siren; }
    else merged.push({ names: [r.name], siren: r.siren, keys: new Set([k]), items: [r] });
  }
  const out: Candidate[] = merged.map((m) => {
    const best = [...m.items].sort((a, b) => b.score - a.score)[0];
    const methods = [...new Set(m.items.map((i) => i.method))];
    let score = best.score + 5 * (methods.length - 1);
    const name = displayName(m.names);
    const account = ctx.accounts.find((a) => (m.siren && a.siren === m.siren) || m.keys.has(companyKey(a.name)));
    const evidence = m.items.sort((a, b) => b.score - a.score).map((i) => i.evidence);
    if (account) {
      score += 10;
      evidence.push({ kind: "ACCOUNT", text: `Déjà dans le CRM : ${account.name}` });
    }
    return { companyName: account?.name ?? name, nameKey: companyKey(account?.name ?? name), siren: m.siren ?? account?.siren ?? null, accountId: account?.id ?? null, score: Math.min(SCORE_CAP, score), method: best.method, methods, evidence };
  });
  const rejected = ctx.rejected ?? new Set<string>();
  return out
    .filter((x) => x.score >= MIN_SCORE && !(p.missionKey && rejected.has(`${p.missionKey}|${x.nameKey}`)))
    .sort((a, b) => b.score - a.score || a.companyName.localeCompare(b.companyName))
    .slice(0, MAX_CANDIDATES);
}

/** Clues of a mission as text for the web search (input of end-client-web@1). */
export function webInput(p: PostingView): string {
  const c = p.clues!;
  return [
    `Intermédiaire : ${p.company ?? "non précisé"}`,
    `Offre : ${p.title}`,
    c.sector.value && `Secteur : ${c.sector.value}`,
    c.companySize.value && `Taille : ${c.companySize.value}`,
    (c.site.name || c.site.city || c.site.department) && `Site : ${[c.site.name, c.site.city, c.site.department && `département ${c.site.department}`].filter(Boolean).join(", ")}`,
    c.program.value && `Programme : ${c.program.value}`,
    c.descriptors.length && `Formules : ${c.descriptors.map((d) => `« ${d.value} »`).join(", ")}`,
    c.stack.length && `Outils : ${c.stack.join(", ")}`,
  ].filter(Boolean).join("\n");
}

/** Missions to send to the web search: no candidate at 60 or above, two clues or more, at most `cap`. */
export function pickWebMissions(best: Map<string, { score: number; posting: PostingView }>, cap: number): string[] {
  return [...best.entries()]
    .filter(([, v]) => v.score < WEB_TRIGGER && clueCount(v.posting.clues) >= 2)
    .sort((a, b) => clueCount(b[1].posting.clues) - clueCount(a[1].posting.clues) || a[0].localeCompare(b[0]))
    .slice(0, cap)
    .map(([k]) => k);
}

// ---------------------------------------------------------------------------- pipeline step

export type EndClientStats = { endClientPostings: number; endClientGuesses: number; webCalls: number; tokensIn: number; tokensOut: number };

export async function runEndClient(now: Date): Promise<EndClientStats> {
  const stats: EndClientStats = { endClientPostings: 0, endClientGuesses: 0, webCalls: 0, tokensIn: 0, tokensOut: 0 };
  const since = new Date(now.getTime() - END_CLIENT_WINDOW_DAYS * DAY);
  const rows = await prisma.jobPosting.findMany({
    where: { status: "ENRICHED", OR: [{ publishedAt: { gte: since } }, { publishedAt: null, fetchedAt: { gte: since } }] },
    select: { id: true, companyRaw: true, posterType: true, publishedAt: true, fetchedAt: true, location: true, title: true, description: true, url: true, missionKey: true, enrichment: true },
  });
  const views = rows.map(postingView).filter((v): v is PostingView => !!v);

  // missions: keys kept stable where possible
  const keys = assignMissions(views.map((v) => ({ id: v.id, text: v.text, date: v.date, department: v.department, modules: v.modules, start: v.start, projectType: v.projectType, missionKey: v.missionKey })));
  for (const v of views) {
    const k = keys.get(v.id)!;
    if (v.missionKey !== k) {
      await prisma.jobPosting.update({ where: { id: v.id }, data: { missionKey: k } });
      await prisma.endClientGuess.updateMany({ where: { postingId: v.id }, data: { missionKey: k } });
      v.missionKey = k;
    }
  }

  const ids = views.map((v) => v.id);
  const [accounts, guesses] = await Promise.all([
    prisma.account.findMany({ select: { id: true, name: true, siren: true } }),
    prisma.endClientGuess.findMany({ where: { postingId: { in: ids } } }),
  ]);
  const missionOf = new Map(views.map((v) => [v.id, v.missionKey!]));
  const confirmed = new Map<string, (typeof guesses)[number]>();
  const rejected = new Set<string>();
  for (const g of guesses) {
    const mk = missionOf.get(g.postingId)!;
    if (g.status === "CONFIRMED" && !confirmed.has(mk)) confirmed.set(mk, g);
    if (g.status === "REJECTED") rejected.add(`${mk}|${g.nameKey}`);
  }
  const ctx: EndClientContext = { postings: views, accounts, directory: searchCompanies, rejected, web: new Map() };
  const targets = views.filter((v) => isIntermediary(v.posterType));
  stats.endClientPostings = targets.length;

  // first pass without the web, then the web for the missions that need it
  const first = new Map<string, Candidate[]>();
  for (const p of targets) if (!confirmed.has(p.missionKey!)) first.set(p.id, await candidatesFor(p, ctx));
  if (webSearchEnabled()) {
    const best = new Map<string, { score: number; posting: PostingView }>();
    for (const p of targets) {
      if (confirmed.has(p.missionKey!)) continue;
      const s = first.get(p.id)?.[0]?.score ?? 0;
      const cur = best.get(p.missionKey!);
      if (!cur || s > cur.score || (s === cur.score && clueCount(p.clues) > clueCount(cur.posting.clues))) best.set(p.missionKey!, { score: Math.max(s, cur?.score ?? 0), posting: p });
    }
    for (const mk of pickWebMissions(best, webSearchCap())) {
      try {
        const r = await searchEndClient(webInput(best.get(mk)!.posting));
        stats.webCalls += 1;
        stats.tokensIn += r.usage.inputTokens;
        stats.tokensOut += r.usage.outputTokens;
        ctx.web!.set(mk, r.data);
      } catch {
        // web search failed: the mission keeps its first-pass candidates
      }
    }
    for (const p of targets) if (ctx.web!.has(p.missionKey!)) first.set(p.id, await candidatesFor(p, ctx));
  }

  for (const p of targets) {
    const mine = guesses.filter((g) => g.postingId === p.id);
    const decided = confirmed.get(p.missionKey!);
    if (decided) {
      // the mission's client is known: this posting carries it, its other proposals are closed
      const own = mine.find((g) => g.nameKey === decided.nameKey);
      if (!own || own.status !== "CONFIRMED") {
        await prisma.endClientGuess.upsert({
          where: { postingId_nameKey: { postingId: p.id, nameKey: decided.nameKey } },
          create: { postingId: p.id, missionKey: p.missionKey, companyName: decided.companyName, nameKey: decided.nameKey, siren: decided.siren, accountId: decided.accountId, score: decided.score, method: "SIBLING", evidence: [{ kind: "SIBLING", text: `Client confirmé sur une autre offre de la même mission` }] as unknown as Prisma.InputJsonValue, status: "CONFIRMED", propagated: true, decidedById: decided.decidedById, decidedAt: decided.decidedAt },
          update: { status: "CONFIRMED", propagated: true, decidedById: decided.decidedById, decidedAt: decided.decidedAt },
        });
      }
      await prisma.endClientGuess.updateMany({ where: { postingId: p.id, status: "PROPOSED", nameKey: { not: decided.nameKey } }, data: { status: "REJECTED", propagated: true, decidedAt: decided.decidedAt } });
      continue;
    }
    const cands = first.get(p.id) ?? [];
    for (const c of cands) {
      const existing = mine.find((g) => g.nameKey === c.nameKey);
      if (existing && existing.status !== "PROPOSED") continue; // a decision is never reversed by a re-run
      const data = { missionKey: p.missionKey, companyName: c.companyName, siren: c.siren, accountId: c.accountId, score: c.score, method: c.method, evidence: c.evidence as unknown as Prisma.InputJsonValue };
      await prisma.endClientGuess.upsert({ where: { postingId_nameKey: { postingId: p.id, nameKey: c.nameKey } }, create: { postingId: p.id, nameKey: c.nameKey, ...data }, update: data });
      stats.endClientGuesses += 1;
    }
    const keep = new Set(cands.map((c) => c.nameKey));
    const stale = mine.filter((g) => g.status === "PROPOSED" && !keep.has(g.nameKey)).map((g) => g.id);
    if (stale.length) await prisma.endClientGuess.deleteMany({ where: { id: { in: stale } } });
  }
  return stats;
}

// ---------------------------------------------------------------------------- decisions

export class EndClientError extends Error {}

/** « C'est lui »: confirms the client for the whole mission; the other proposals of the mission are closed. */
export async function confirmGuess(guessId: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const g = await tx.endClientGuess.findUnique({ where: { id: guessId } });
    if (!g) throw new EndClientError("Proposition introuvable.");
    if (g.status === "CONFIRMED") return g;
    const now = new Date();
    const mk = g.missionKey;
    const postings = mk ? await tx.jobPosting.findMany({ where: { missionKey: mk }, select: { id: true, posterType: true, companyRaw: true } }) : [{ id: g.postingId, posterType: null, companyRaw: null }];
    if (mk && (await tx.endClientGuess.count({ where: { missionKey: mk, status: "CONFIRMED", nameKey: { not: g.nameKey } } })) > 0) {
      throw new EndClientError("Un autre client est déjà confirmé pour cette mission.");
    }
    await tx.endClientGuess.update({ where: { id: g.id }, data: { status: "CONFIRMED", propagated: false, decidedById: userId, decidedAt: now } });
    for (const p of postings) {
      if (p.id === g.postingId) continue;
      if (p.posterType && !isIntermediary(posterTypeOf(p.companyRaw, p.posterType))) continue;
      await tx.endClientGuess.upsert({
        where: { postingId_nameKey: { postingId: p.id, nameKey: g.nameKey } },
        create: { postingId: p.id, missionKey: mk, companyName: g.companyName, nameKey: g.nameKey, siren: g.siren, accountId: g.accountId, score: g.score, method: "SIBLING", evidence: [{ kind: "SIBLING", text: "Client confirmé sur une autre offre de la même mission", postingId: g.postingId }] as unknown as Prisma.InputJsonValue, status: "CONFIRMED", propagated: true, decidedById: userId, decidedAt: now },
        update: { status: "CONFIRMED", propagated: true, decidedById: userId, decidedAt: now },
      });
    }
    const ids = postings.map((p) => p.id);
    await tx.endClientGuess.updateMany({ where: { postingId: { in: ids }, status: "PROPOSED", nameKey: { not: g.nameKey } }, data: { status: "REJECTED", propagated: true, decidedById: userId, decidedAt: now } });
    await audit(userId, "signal.end_client_confirm", { type: "JobPosting", id: g.postingId }, { company: g.companyName, method: g.method, score: g.score, mission: mk ?? null }, tx);
    return g;
  });
}

/** « Pas lui »: this company is not proposed again for the mission. */
export async function rejectGuess(guessId: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const g = await tx.endClientGuess.findUnique({ where: { id: guessId } });
    if (!g) throw new EndClientError("Proposition introuvable.");
    if (g.status === "CONFIRMED" && g.convertedAt) throw new EndClientError("Ce client a déjà servi à créer une opportunité.");
    const now = new Date();
    await tx.endClientGuess.update({ where: { id: g.id }, data: { status: "REJECTED", propagated: false, decidedById: userId, decidedAt: now } });
    if (g.missionKey) {
      await tx.endClientGuess.updateMany({ where: { missionKey: g.missionKey, nameKey: g.nameKey, id: { not: g.id } }, data: { status: "REJECTED", propagated: true, decidedById: userId, decidedAt: now } });
    }
    await audit(userId, "signal.end_client_reject", { type: "JobPosting", id: g.postingId }, { company: g.companyName, method: g.method, score: g.score, mission: g.missionKey ?? null }, tx);
    return g;
  });
}

/** Precision line: decisions taken this month by hand (not propagated), per method. */
export async function endClientPrecision(now: Date) {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await prisma.endClientGuess.groupBy({ by: ["method", "status"], where: { propagated: false, decidedAt: { gte: from }, status: { in: ["CONFIRMED", "REJECTED"] } }, _count: true });
  const by = new Map<EndClientMethod, { confirmed: number; rejected: number }>();
  for (const r of rows) {
    const v = by.get(r.method) ?? { confirmed: 0, rejected: 0 };
    if (r.status === "CONFIRMED") v.confirmed += r._count;
    else v.rejected += r._count;
    by.set(r.method, v);
  }
  return [...by.entries()].map(([method, v]) => ({ method, label: METHOD_LABELS[method], ...v }));
}
