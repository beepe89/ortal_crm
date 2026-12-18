// F5 job postings as evidence: every enriched SAP posting (backfill included). Facts come from the F5 reading
// (no second LLM call): one HIRING fact per module, one PROJECT fact when the project type is stated.
import { prisma } from "@/lib/prisma";
import { JobEnrichment } from "@/lib/llm/prompts/job-enrich";
import { canonicalProduct, productsIn } from "@/lib/radar/products";
import { isIntermediary, posterTypeOf } from "@/lib/market/intermediaries";
import { LICENCES, type Collector, type RawEvidence, type StructuredFact } from "@/lib/radar/types";

const WINDOW_DAYS = 60; // an intermediary's offer becomes evidence once its end client is confirmed, possibly days later

const PROJECT: Record<string, string> = { S4_MIGRATION: "MIGRATION", ROLLOUT: "ROLLOUT", UPGRADE: "UPGRADE", RUN_AMS: "RUN_AMS", GREENFIELD: "GREENFIELD" };

export function factsFromReading(e: JobEnrichment, text: string, observedAt: Date): StructuredFact[] {
  const facts: StructuredFact[] = [];
  for (const s of e.skills) {
    facts.push({ type: "HIRING", data: { role: null, module: s.name, contractType: e.contractType.value, level: s.level }, quote: s.evidence, confidence: 0.9, observedAt });
  }
  const p = e.projectType.value && PROJECT[e.projectType.value];
  if (p && e.projectType.evidence) facts.push({ type: "PROJECT", data: { projectType: p, phase: "BUILD", startDate: e.startDate.value, endDate: null }, quote: e.projectType.evidence, confidence: 0.7, observedAt });
  for (const product of productsIn(text)) facts.push({ type: "SAP_PRODUCT", data: { product: canonicalProduct(product), version: null }, quote: e.relevant.evidence ?? text.slice(0, 160), confidence: 0.6, observedAt });
  return facts;
}

export const jobs: Collector = {
  kind: "JOB_POSTING",
  async collect(_source, since, ctx) {
    const from = new Date(Math.min(since.getTime(), ctx.now.getTime() - WINDOW_DAYS * 86_400_000));
    const rows = await prisma.jobPosting.findMany({
      where: { status: "ENRICHED", evidence: null, OR: [{ publishedAt: { gte: from } }, { publishedAt: null, fetchedAt: { gte: from } }] },
      include: { signal: { select: { accountId: true, siren: true } } },
    });
    const out: RawEvidence[] = [];
    for (const p of rows) {
      const r = JobEnrichment.safeParse(p.enrichment);
      if (!r.success || r.data.relevant.value !== true) continue;
      const date = p.publishedAt ?? p.fetchedAt;
      const text = `${p.title}\n${p.description}`;
      // an intermediary's offer is evidence about its confirmed end client when there is one (WO-007)
      const client = await prisma.endClientGuess.findFirst({ where: { postingId: p.id, status: "CONFIRMED" }, select: { companyName: true, siren: true } });
      // an intermediary's offer says nothing about the intermediary's own SAP: skipped until its client is known
      if (isIntermediary(posterTypeOf(p.companyRaw, p.posterType ?? r.data.posterType.value)) && !client) continue;
      out.push({
        source: "JOB_POSTING", externalId: p.id, url: p.url, title: p.title, publishedAt: date, rawText: text.slice(0, 20_000),
        licence: p.source === "adzuna" ? LICENCES.ADZUNA : LICENCES.FRANCE_TRAVAIL,
        companyName: client?.companyName ?? p.companyRaw, siren: client ? client.siren : p.signal?.siren ?? null, jobPostingId: p.id,
        facts: factsFromReading(r.data, text, date),
      });
    }
    return out;
  },
};
