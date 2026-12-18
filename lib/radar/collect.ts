// Daily radar job (WO-008 §5): collectors → evidence (deduplicated by source and id) → facts → resolution.
import type { EvidenceSource, Prisma, RadarSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fakeCallCount } from "@/lib/llm";
import type { JobStats } from "@/lib/jobs/run";
import { boamp } from "@/lib/radar/sources/boamp";
import { ted } from "@/lib/radar/sources/ted";
import { decp } from "@/lib/radar/sources/decp";
import { bodacc } from "@/lib/radar/sources/bodacc";
import { press } from "@/lib/radar/sources/press";
import { jobs } from "@/lib/radar/sources/jobs";
import { extractFacts, RADAR_PROMPT_VERSION, textHash } from "@/lib/radar/extract";
import { resolveCompany } from "@/lib/radar/resolve";
import { refreshRadarAccounts } from "@/lib/radar/account";
import type { CollectContext, Collector, RawEvidence } from "@/lib/radar/types";

const DAY = 86_400_000;
export const COLLECTORS: Partial<Record<EvidenceSource, Collector>> = { JOB_POSTING: jobs, BOAMP: boamp, TED: ted, DECP: decp, BODACC: bodacc, PRESS: press };
// first run of a source: how far back to look (public contracts: long enough to see renewals)
const BACKFILL_DAYS: Partial<Record<EvidenceSource, number>> = { DECP: 6 * 365, BOAMP: 365, TED: 365, BODACC: 365, PRESS: 30, JOB_POSTING: 90 };
// BODACC last: it needs the SAP facts found by the others
const ORDER: EvidenceSource[] = ["JOB_POSTING", "BOAMP", "TED", "DECP", "PRESS", "BODACC"];

export const radarDemo = () => process.env.RADAR_DEMO === "true" || !!process.env.VITEST;

export const SAP_FACT_TYPES = ["SAP_PRODUCT", "PROJECT"] as const;

/** SIRENs of accounts with at least one SAP fact. */
export async function radarSirens(): Promise<string[]> {
  const rows = await prisma.account.findMany({ where: { siren: { not: null }, facts: { some: { type: { in: [...SAP_FACT_TYPES] } } } }, select: { siren: true } });
  return rows.map((r) => r.siren!);
}

export const collectContext = (now: Date): CollectContext => ({ now, demo: radarDemo(), radarSirens });

type SourceStats = { fetched: number; new: number; resolved: number; pending: number; facts: number; dropped: number; cached: number };
const emptyStats = (): SourceStats => ({ fetched: 0, new: 0, resolved: 0, pending: 0, facts: 0, dropped: 0, cached: 0 });

/** Saves new evidence of one source, extracts facts and resolves the company. Returns the counts. */
export async function storeEvidence(items: RawEvidence[], usage: { llmCalls: number; tokensIn: number; tokensOut: number }, opts: { accountId?: string; userId?: string } = {}) {
  const s = emptyStats();
  s.fetched = items.length;
  const accounts = await prisma.account.findMany({ select: { id: true, name: true, siren: true } });
  for (const raw of items) {
    const exists = await prisma.evidence.findUnique({ where: { source_externalId: { source: raw.source, externalId: raw.externalId } }, select: { id: true } });
    if (exists) continue;
    const hash = textHash(raw.rawText);

    // facts: structured ones as given; otherwise one model call per text, reused when the same text was read before
    let facts = raw.facts?.map((f) => ({ ...f, observedAt: f.observedAt ?? raw.publishedAt })) ?? null;
    let company: string | null = null;
    let model: string | null = null;
    let dropped = 0;
    if (!facts) {
      const same = await prisma.evidence.findFirst({ where: { textHash: hash, promptVersion: RADAR_PROMPT_VERSION, enrichedAt: { not: null } }, include: { facts: true } });
      if (same) {
        facts = same.facts.map((f) => ({ type: f.type, data: f.data as Record<string, unknown>, quote: f.quote, confidence: f.confidence, observedAt: f.observedAt }));
        company = same.companyName;
        model = same.model;
        s.cached += 1;
      } else {
        const r = await extractFacts(raw);
        usage.llmCalls += 1;
        usage.tokensIn += r.tokensIn;
        usage.tokensOut += r.tokensOut;
        facts = r.facts.map((f) => ({ ...f, observedAt: raw.publishedAt }));
        company = r.company;
        model = r.model;
        dropped = r.dropped;
      }
    }
    const companyName = raw.companyName ?? company;
    const res = opts.accountId
      ? { resolution: "RESOLVED" as const, accountId: opts.accountId, candidateName: null, candidateSiren: null, candidateConfidence: null }
      : await resolveCompany({ siren: raw.siren, companyName }, accounts);
    await prisma.evidence.create({
      data: {
        source: raw.source, externalId: raw.externalId, url: raw.url, title: raw.title, publishedAt: raw.publishedAt, rawText: raw.rawText, textHash: hash,
        licence: raw.licence, companyName, siren: raw.siren, jobPostingId: raw.jobPostingId ?? null, ...res, resolvedById: opts.userId ?? null,
        enrichedAt: new Date(), model: raw.facts ? "structured" : model, promptVersion: raw.facts ? null : RADAR_PROMPT_VERSION, factsDropped: dropped,
        facts: { create: facts.map((f) => ({ type: f.type, data: f.data as Prisma.InputJsonValue, quote: f.quote, confidence: f.confidence, observedAt: f.observedAt, accountId: res.accountId })) },
      },
    });
    s.new += 1;
    s.facts += facts.length;
    s.dropped += dropped;
    if (res.resolution === "RESOLVED") s.resolved += 1;
    else s.pending += 1;
  }
  return s;
}

/** Runs one source; `dryRun` collects without saving (« Tester » on /radar/sources). */
export async function runSource(src: Pick<RadarSource, "id" | "kind" | "label" | "config" | "lastRunAt">, now: Date, opts: { dryRun?: boolean; sinceDays?: number } = {}) {
  const c = COLLECTORS[src.kind];
  if (!c) throw new Error(`Pas de collecteur pour ${src.kind}.`);
  const since = opts.sinceDays !== undefined ? new Date(now.getTime() - opts.sinceDays * DAY) : src.lastRunAt ?? new Date(now.getTime() - (BACKFILL_DAYS[src.kind] ?? 30) * DAY);
  return c.collect(src, since, collectContext(now));
}

export async function runRadarCollect(now: Date): Promise<JobStats> {
  const sources = await prisma.radarSource.findMany({ where: { active: true } });
  const usage = { llmCalls: 0, tokensIn: 0, tokensOut: 0 };
  const fakeBefore = fakeCallCount();
  const perSource: Record<string, SourceStats> = {};
  const errors: string[] = [];
  const sorted = [...sources].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  for (const src of sorted) {
    if (!COLLECTORS[src.kind]) continue;
    try {
      const items = await runSource(src, now);
      const s = await storeEvidence(items, usage);
      const key = src.kind === "PRESS" ? `PRESS:${src.label}` : src.kind;
      perSource[key] = s;
      await prisma.radarSource.update({ where: { id: src.id }, data: { lastRunAt: now, lastError: null, lastCount: s.new } });
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 300) : String(e);
      errors.push(`${src.label} : ${msg}`);
      await prisma.radarSource.update({ where: { id: src.id }, data: { lastError: msg } });
    }
  }
  const total = Object.values(perSource).reduce((t, s) => {
    for (const k of Object.keys(t) as (keyof SourceStats)[]) t[k] += s[k];
    return t;
  }, emptyStats());
  // pictures and heat of the radar accounts (also when nothing new: pressure and momentum move with time)
  let accountsRefreshed = 0;
  try {
    accountsRefreshed = await refreshRadarAccounts(now);
  } catch (e) {
    errors.push(`Comptes : ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
  }
  const bySource = Object.entries(perSource).map(([k, s]) => `${k} : ${s.fetched} lus, ${s.new} nouveaux, ${s.resolved} rattachés, ${s.pending} en attente, ${s.facts} faits${s.dropped ? `, ${s.dropped} écartés (citation absente)` : ""}`);
  return { ...total, ...usage, accountsRefreshed, providerCalls: fakeCallCount() - fakeBefore, bySource, errors };
}

/** Retention (spec F6, compliance): evidence text kept 24 months; facts, links and titles stay. */
export async function purgeEvidenceText(now: Date) {
  const before = new Date(Date.UTC(now.getUTCFullYear() - 2, now.getUTCMonth(), now.getUTCDate()));
  const r = await prisma.evidence.updateMany({ where: { publishedAt: { lt: before }, rawText: { not: "" } }, data: { rawText: "" } });
  return r.count;
}
