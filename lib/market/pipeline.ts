// Market watch pipeline (spec F5 steps 1–7): fetch → pre-filter → de-duplicate → enrich (LLM, cached by
// content hash) → resolve the company → aggregate into signals → score. Idempotent; `now` is a parameter.
import type { AccountStatus, PosterType, Prisma, SignalKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { extract, fakeCallCount } from "@/lib/llm";
import { JobEnrichment, PROMPT_VERSION as JOB_PROMPT_VERSION } from "@/lib/llm/prompts/job-enrich";
import { needsClues, readClues, readPosting } from "@/lib/market/read";
import { SignalSummary, SUMMARY_PROMPT, PROMPT_VERSION as SUMMARY_PROMPT_VERSION, fakeSummaryDefault, type SummaryInput } from "@/lib/llm/prompts/signal-summary";
import { lookupCompany } from "@/lib/companies";
import { mapSkill } from "@/lib/profile-import";
import { SOURCE_LABELS, activeSources, selectedSources, type JobSource, type RawPosting } from "@/lib/market/sources";
import { companyKey, contentHash, displayName, duplicateKey, mentionsSap } from "@/lib/market/normalize";
import { scoreSignal, type BenchConsultant } from "@/lib/market/scoring";
import type { Requirement } from "@/lib/matching";
import type { JobStats } from "@/lib/jobs/run";
import { MAX_SKILL_LEVEL } from "@/lib/skill-levels";
import { isIntermediary, isJunkCompany, posterTypeOf } from "@/lib/market/intermediaries";
import { runEndClient } from "@/lib/market/end-client";

const DAY = 86_400_000;
export const SIGNAL_WINDOW_DAYS = 60;
const DUPLICATE_WINDOW_DAYS = 14;
const FETCH_LOOKBACK_DAYS = 7;

type Stats = {
  fetched: number; created: number; filtered: number; duplicates: number; enriched: number; cached: number;
  irrelevant: number; failed: number; signalsCreated: number; signalsUpdated: number; llmCalls: number;
  tokensIn: number; tokensOut: number; errors: string[];
  reread: number; signalsRemoved: number; endClientPostings: number; endClientGuesses: number; webCalls: number;
};
// intermediaries' readings without clues are completed, a few per run
const REREAD_PER_RUN = 100;

const kindOf = (t: PosterType): SignalKind => (isIntermediary(t) ? "INTERMEDIARY" : "END_CLIENT");
const postedAt = (p: { publishedAt: Date | null; fetchedAt: Date }) => p.publishedAt ?? p.fetchedAt;

/** Skill requirements of a set of enrichments: catalogue skills, highest level seen, headcount 1. */
export function requirementsOf(enrichments: JobEnrichment[], catalog: { id: string; name: string }[], aliases: { alias: string; skillId: string }[]) {
  const req = new Map<string, Requirement>();
  const unmapped = new Set<string>();
  for (const e of enrichments) {
    for (const s of e.skills) {
      const id = mapSkill(s.name, catalog, aliases);
      if (!id) { unmapped.add(s.name); continue; }
      const cur = req.get(id);
      req.set(id, { skillId: id, levelRequired: Math.min(MAX_SKILL_LEVEL, Math.max(cur?.levelRequired ?? 0, s.level)), headcount: 1 });
    }
  }
  return { requirements: [...req.values()], unmapped: [...unmapped] };
}

/** Bench as seen by the scoring: active consultants, their skill levels and staffings. */
export async function loadBench(): Promise<BenchConsultant[]> {
  const rows = await prisma.consultant.findMany({
    where: { active: true, user: { active: true } },
    include: { user: { select: { name: true } }, skills: true, staffings: { select: { startDate: true, endDate: true, allocation: true } } },
  });
  return rows.map((c) => ({ id: c.id, name: c.user.name, levels: new Map(c.skills.map((s) => [s.skillId, s.level])), staffings: c.staffings }));
}

async function fetchAll(sources: JobSource[], now: Date, stats: Stats): Promise<RawPosting[]> {
  const queries = await prisma.watchQuery.findMany({ where: { active: true } });
  const since = new Date(now.getTime() - FETCH_LOOKBACK_DAYS * DAY);
  const seen = new Map<string, RawPosting>();
  for (const q of queries) {
    for (const s of sources) {
      try {
        for (const p of await s.search(q, since, now)) seen.set(`${p.source}:${p.externalId}`, p);
      } catch (e) {
        stats.errors.push(`${s.name} « ${q.label} » : ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  stats.fetched = seen.size;
  return [...seen.values()];
}

export async function runMarketWatch(now: Date, opts: { sources?: JobSource[] } = {}): Promise<JobStats> {
  const stats: Stats = { fetched: 0, created: 0, filtered: 0, duplicates: 0, enriched: 0, cached: 0, irrelevant: 0, failed: 0, signalsCreated: 0, signalsUpdated: 0, llmCalls: 0, tokensIn: 0, tokensOut: 0, errors: [], reread: 0, signalsRemoved: 0, endClientPostings: 0, endClientGuesses: 0, webCalls: 0 };
  const fakeBefore = fakeCallCount();
  let llmCalls = 0;

  // 1. fetch and upsert by (source, externalId)
  const sources = opts.sources ?? activeSources();
  if (!opts.sources) {
    for (const s of selectedSources()) if (!sources.includes(s)) stats.errors.push(`${SOURCE_LABELS[s.name]} : pas de clé d'API, source ignorée.`);
  }
  for (const p of await fetchAll(sources, now, stats)) {
    const existing = await prisma.jobPosting.findUnique({ where: { source_externalId: { source: p.source, externalId: p.externalId } } });
    if (existing) {
      await prisma.jobPosting.update({ where: { id: existing.id }, data: { lastSeenAt: now } });
      continue;
    }
    await prisma.jobPosting.create({ data: { ...p, contentHash: contentHash(p), fetchedAt: now, lastSeenAt: now } });
    stats.created += 1;
  }

  // offers whose reading failed in the last 7 days are read again (a failure is often transient)
  await prisma.jobPosting.updateMany({ where: { status: "FAILED", fetchedAt: { gte: new Date(now.getTime() - FETCH_LOOKBACK_DAYS * DAY) } }, data: { status: "NEW" } });

  // 2–4. process new postings, oldest first, so the original of a duplicate is always the earlier one
  const fresh = await prisma.jobPosting.findMany({ where: { status: "NEW" }, orderBy: [{ publishedAt: "asc" }, { fetchedAt: "asc" }] });
  for (const p of fresh) {
    if (!mentionsSap(p.title, p.description)) {
      await prisma.jobPosting.update({ where: { id: p.id }, data: { status: "FILTERED" } });
      stats.filtered += 1;
      continue;
    }
    const key = duplicateKey(p);
    const t = postedAt(p).getTime();
    const candidates = await prisma.jobPosting.findMany({
      where: { id: { not: p.id }, status: { in: ["ENRICHED", "NEW"] }, duplicateOfId: null, OR: [{ publishedAt: { gte: new Date(t - DUPLICATE_WINDOW_DAYS * DAY), lte: new Date(t + DUPLICATE_WINDOW_DAYS * DAY) } }, { publishedAt: null }] },
      orderBy: [{ publishedAt: "asc" }, { fetchedAt: "asc" }],
    });
    const original = candidates.find((c) => duplicateKey(c) === key && (c.publishedAt ?? c.fetchedAt) <= postedAt(p) && c.id !== p.id);
    if (original) {
      await prisma.jobPosting.update({ where: { id: p.id }, data: { status: "DUPLICATE", duplicateOfId: original.id, signalId: original.signalId } });
      stats.duplicates += 1;
      continue;
    }
    // cache: same content already read with the same prompt version
    const cached = await prisma.jobPosting.findFirst({ where: { contentHash: p.contentHash, promptVersion: JOB_PROMPT_VERSION, id: { not: p.id }, status: "ENRICHED" } });
    try {
      let enrichment: JobEnrichment;
      let model: string;
      if (cached?.enrichment) {
        enrichment = JobEnrichment.parse(cached.enrichment);
        model = cached.model ?? "";
        stats.cached += 1;
      } else {
        const r = await readPosting(p);
        llmCalls += r.calls;
        stats.tokensIn += r.tokensIn;
        stats.tokensOut += r.tokensOut;
        enrichment = r.enrichment;
        model = r.model;
      }
      await prisma.jobPosting.update({
        where: { id: p.id },
        data: { status: "ENRICHED", enrichment: enrichment as unknown as Prisma.InputJsonValue, model, promptVersion: JOB_PROMPT_VERSION, posterType: posterTypeOf(p.companyRaw, enrichment.posterType.value) },
      });
      stats.enriched += 1;
      if (!enrichment.relevant.value) stats.irrelevant += 1;
    } catch (e) {
      await prisma.jobPosting.update({ where: { id: p.id }, data: { status: "FAILED" } });
      stats.failed += 1;
      stats.errors.push(`${p.title} : ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
    }
  }

  // intermediaries' readings without clues (before WO-007, or when that call failed): read the clues only
  const since = new Date(now.getTime() - SIGNAL_WINDOW_DAYS * DAY);
  const enriched = await prisma.jobPosting.findMany({
    where: { status: "ENRICHED", OR: [{ publishedAt: { gte: since } }, { publishedAt: null, fetchedAt: { gte: since } }] },
    orderBy: { publishedAt: "desc" },
  });
  const stale = enriched
    .map((p) => ({ p, e: JobEnrichment.safeParse(p.enrichment) }))
    .filter((x) => x.e.success && !x.e.data.clues && needsClues(x.p.companyRaw, x.e.data))
    .slice(0, REREAD_PER_RUN);
  for (const { p, e } of stale) {
    try {
      const c = await readClues(p);
      llmCalls += 1;
      stats.tokensIn += c.tokensIn;
      stats.tokensOut += c.tokensOut;
      await prisma.jobPosting.update({ where: { id: p.id }, data: { enrichment: { ...e.data!, clues: c.clues } as unknown as Prisma.InputJsonValue, posterType: posterTypeOf(p.companyRaw, e.data!.posterType.value) } });
      stats.reread += 1;
    } catch (err) {
      stats.errors.push(`${p.title} (indices) : ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
    }
  }

  // WO-007: missions and probable end clients of intermediary offers
  try {
    const ec = await runEndClient(now);
    stats.endClientPostings = ec.endClientPostings;
    stats.endClientGuesses = ec.endClientGuesses;
    stats.webCalls = ec.webCalls;
    stats.tokensIn += ec.tokensIn;
    stats.tokensOut += ec.tokensOut;
  } catch (e) {
    stats.errors.push(`Client final : ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
  }

  // 5–7. aggregate relevant postings of the last 60 days into signals, resolve the company, score
  const agg = await aggregate(now);
  stats.signalsCreated = agg.created;
  stats.signalsUpdated = agg.updated;
  stats.signalsRemoved = agg.removed;
  llmCalls += agg.llmCalls;
  stats.tokensIn += agg.tokensIn;
  stats.tokensOut += agg.tokensOut;
  stats.llmCalls = llmCalls;
  // the fake provider counts its own calls: the tests assert on it (zero on a second run)
  return { ...stats, providerCalls: fakeCallCount() - fakeBefore, errors: stats.errors.slice(0, 20) };
}

async function resolveCompany(name: string, accounts: { id: string; name: string; siren: string | null; status: AccountStatus }[]) {
  const key = companyKey(name);
  const account = accounts.find((a) => companyKey(a.name) === key);
  if (account) return { accountId: account.id, accountName: account.name, siren: account.siren, confidence: account.siren ? "high" : null, accountStatus: account.status };
  try {
    const found = await lookupCompany({ query: name });
    const exact = found.find((c) => companyKey(c.name) === key);
    const best = exact ?? found[0];
    if (!best) return { accountId: null, accountName: null, siren: null, confidence: null, accountStatus: null };
    const byStatus = accounts.find((a) => a.siren === best.siren);
    return {
      accountId: byStatus?.id ?? null,
      accountName: byStatus?.name ?? null,
      siren: best.siren,
      confidence: exact ? (found.length === 1 ? "high" : "medium") : "low",
      accountStatus: byStatus?.status ?? null,
    };
  } catch {
    return { accountId: null, accountName: null, siren: null, confidence: null, accountStatus: null };
  }
}

async function aggregate(now: Date) {
  const out = { created: 0, updated: 0, removed: 0, llmCalls: 0, tokensIn: 0, tokensOut: 0 };
  const since = new Date(now.getTime() - SIGNAL_WINDOW_DAYS * DAY);
  const postings = await prisma.jobPosting.findMany({
    where: { status: "ENRICHED", OR: [{ publishedAt: { gte: since } }, { publishedAt: null, fetchedAt: { gte: since } }] },
    orderBy: { publishedAt: "asc" },
  });
  const relevant = postings
    .map((p) => ({ p, e: JobEnrichment.safeParse(p.enrichment) }))
    .filter((x): x is { p: typeof x.p; e: { success: true; data: JobEnrichment } } => x.e.success && x.e.data.relevant.value === true && !isJunkCompany(x.p.companyRaw));

  const groups = new Map<string, typeof relevant>();
  for (const x of relevant) {
    const kind = kindOf(posterTypeOf(x.p.companyRaw, x.p.posterType ?? x.e.data.posterType.value));
    const k = `${companyKey(x.p.companyRaw!)}::${kind}`;
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }

  const [catalog, aliases, accounts, bench] = await Promise.all([
    prisma.skill.findMany({ select: { id: true, name: true } }),
    prisma.skillAlias.findMany({ select: { alias: true, skillId: true } }),
    prisma.account.findMany({ select: { id: true, name: true, siren: true, status: true } }),
    loadBench(),
  ]);

  for (const [k, items] of groups) {
    const [key, kind] = k.split("::") as [string, SignalKind];
    const name = displayName(items.map((x) => x.p.companyRaw!));
    const enrichments = items.map((x) => x.e.data);
    const endClients = [...new Set(enrichments.map((e) => e.endClient.value).filter((v): v is string => !!v))];
    const firstSeenAt = postedAt(items[0].p);
    const lastSeenAt = items.map((x) => postedAt(x.p)).sort((a, b) => b.getTime() - a.getTime())[0];
    const existing = await prisma.marketSignal.findUnique({ where: { companyKey_kind: { companyKey: key, kind } }, include: { account: true, postings: { select: { id: true } } } });

    // company: resolved once, when the signal appears (never creates an Account)
    const company = existing
      ? { accountId: existing.accountId, accountName: existing.account?.name ?? null, siren: existing.siren, confidence: existing.sirenConfidence, accountStatus: existing.account?.status ?? null }
      : await resolveCompany(name, accounts);

    const shown = company.accountName ?? name;

    // summary: only when the set of offers changed (one LLM call per new or grown signal)
    const ids = new Set(items.map((x) => x.p.id));
    const changed = !existing || existing.postings.filter((p) => ids.has(p.id)).length !== ids.size;
    let summary = existing?.summary ?? "";
    let summaryEvidence = existing?.summaryEvidence ?? null;
    let model = existing?.model ?? null;
    if (changed) {
      const input: SummaryInput = {
        company: shown, kind, endClients,
        offers: items.map((x) => ({ title: x.p.title, modules: x.e.data.skills.map((s) => s.name), projectType: x.e.data.projectType.value, startDate: x.e.data.startDate.value, evidence: x.e.data.projectType.evidence ?? x.e.data.relevant.evidence })),
      };
      const r = await extract(SignalSummary, JSON.stringify(input), { prompt: SUMMARY_PROMPT, promptVersion: SUMMARY_PROMPT_VERSION, fakeDefault: fakeSummaryDefault });
      out.llmCalls += 1;
      out.tokensIn += r.usage.inputTokens;
      out.tokensOut += r.usage.outputTokens;
      summary = r.data.summary;
      summaryEvidence = r.data.evidence || null;
      model = r.model;
    }

    const { requirements } = requirementsOf(enrichments, catalog, aliases);
    const starts = enrichments.map((e) => e.startDate.value).filter((v): v is string => !!v && /^\d{4}-\d{2}$/.test(v)).sort();
    const { score, breakdown } = scoreSignal({
      requirements, bench, kind,
      start: starts[0] ? new Date(`${starts[0]}-01T00:00:00Z`) : null,
      posterTypes: enrichments.map((e) => e.posterType.value),
      lastSeenAt, accountStatus: company.accountStatus, today: now,
    });

    const data = {
      companyName: shown, kind, score, scoreBreakdown: breakdown as unknown as Prisma.InputJsonValue, summary, summaryEvidence, endClients,
      firstSeenAt, lastSeenAt, model, promptVersion: JOB_PROMPT_VERSION,
      siren: company.siren, sirenConfidence: company.confidence, accountId: company.accountId,
    };
    let signalId: string;
    if (existing) {
      // a snooze ends by itself; other statuses are kept (a dismissed company stays dismissed)
      const wake = existing.status === "SNOOZED" && existing.snoozedUntil && existing.snoozedUntil <= now;
      signalId = (await prisma.marketSignal.update({ where: { id: existing.id }, data: { ...data, ...(wake ? { status: "OPEN", snoozedUntil: null } : {}) } })).id;
      if (changed) out.updated += 1;
    } else {
      signalId = (await prisma.marketSignal.create({ data: { ...data, companyKey: key } })).id;
      out.created += 1;
    }
    await prisma.jobPosting.updateMany({ where: { id: { in: [...ids] } }, data: { signalId } });
    await prisma.jobPosting.updateMany({ where: { duplicateOfId: { in: [...ids] } }, data: { signalId } });
  }
  // offers moved to another signal (an offer reclassified as an intermediary's, WO-007): an untreated signal
  // left without offers is removed; converted or dismissed ones are kept for their history
  const empty = await prisma.marketSignal.deleteMany({ where: { status: { in: ["OPEN", "WATCHED", "SNOOZED"] }, postings: { none: {} } } });
  out.removed = empty.count;
  return out;
}

/** Retention (spec F5): postings older than 90 days are deleted unless their signal was converted. */
export async function purgePostings(now: Date) {
  const before = new Date(now.getTime() - 90 * DAY);
  const old = { fetchedAt: { lt: before }, OR: [{ signalId: null }, { signal: { status: { not: "CONVERTED" as const } } }] };
  // duplicates first, so no original is deleted under a remaining duplicate
  const dups = await prisma.jobPosting.deleteMany({ where: { ...old, duplicateOfId: { not: null } } });
  const rest = await prisma.jobPosting.deleteMany({ where: old });
  return dups.count + rest.count;
}
