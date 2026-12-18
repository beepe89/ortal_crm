// Radar metrics (WO-011 §4) for the top of /radar.
import type { EvidenceSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { costEur } from "@/lib/agent/runtime";

const DAY = 86_400_000;

export async function loadRadarMetrics(now: Date) {
  const week = new Date(now.getTime() - 7 * DAY);
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [accounts, newBySource, files, converted, decided, agent, runs] = await Promise.all([
    prisma.account.count({ where: { facts: { some: { type: { in: ["SAP_PRODUCT", "PROJECT"] } } } } }),
    prisma.evidence.groupBy({ by: ["source"], where: { createdAt: { gte: week } }, _count: true }),
    prisma.leadFile.count(),
    prisma.leadFile.count({ where: { status: "CONVERTED" } }),
    prisma.leadFile.findMany({ where: { status: { in: ["CONVERTED", "DISCARDED"] } }, select: { status: true, account: { select: { evidences: { select: { source: true }, orderBy: { publishedAt: "asc" }, take: 1 } } } } }),
    prisma.agentRun.aggregate({ where: { startedAt: { gte: month } }, _sum: { costEur: true } }),
    prisma.jobRun.findMany({ where: { startedAt: { gte: month }, job: { in: ["radar_collect", "radar_watch", "market_watch", "digest"] } }, select: { stats: true } }),
  ]);
  const bySource = new Map<EvidenceSource, { converted: number; total: number }>();
  for (const f of decided) {
    const src = f.account.evidences[0]?.source;
    if (!src) continue;
    const v = bySource.get(src) ?? { converted: 0, total: 0 };
    v.total += 1;
    if (f.status === "CONVERTED") v.converted += 1;
    bySource.set(src, v);
  }
  const tokens = runs.reduce((t, r) => {
    const s = (r.stats ?? {}) as { tokensIn?: number; tokensOut?: number };
    return { in: t.in + (s.tokensIn ?? 0), out: t.out + (s.tokensOut ?? 0) };
  }, { in: 0, out: 0 });
  const pricesSet = !!process.env.LLM_PRICE_INPUT_PER_MTOK && !!process.env.LLM_PRICE_OUTPUT_PER_MTOK;
  const sourcesCost = costEur(tokens.in, tokens.out);
  const agentCost = agent._sum.costEur ?? 0;
  return {
    accounts,
    newThisWeek: newBySource.map((x) => ({ source: x.source, count: x._count })).sort((a, b) => b.count - a.count),
    files, converted,
    conversion: [...bySource.entries()].map(([source, v]) => ({ source, ...v, rate: Math.round((v.converted / v.total) * 100) })),
    cost: { pricesSet, total: Math.round((agentCost + sourcesCost) * 100) / 100, agent: Math.round(agentCost * 100) / 100, sources: Math.round(sourcesCost * 100) / 100 },
  };
}
