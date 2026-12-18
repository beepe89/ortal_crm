// Recomputes the SAP picture and heat of radar accounts (WO-009): after each radar run, after a resolution.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lookupCompany } from "@/lib/companies";
import { mapSkill } from "@/lib/profile-import";
import { skillFitScore, type Requirement } from "@/lib/matching";
import { loadBench } from "@/lib/market/pipeline";
import { computePicture, type FactRow, type Picture } from "@/lib/radar/picture";
import { computeHeat, DEFAULT_WEIGHTS, pushHistory, type Weights } from "@/lib/radar/heat";

const DAY = 86_400_000;

export async function activeWeights(): Promise<{ version: number; weights: Weights }> {
  const w = await prisma.radarWeights.findFirst({ where: { status: "ACTIVE" }, orderBy: { version: "desc" } });
  return w ? { version: w.version, weights: { ...DEFAULT_WEIGHTS, ...(w.weights as Partial<Weights>) } } : { version: 0, weights: DEFAULT_WEIGHTS };
}

/** Skill requirements implied by the picture: modules of open roles and products in use or planned. */
export function requirementsOfPicture(p: Picture, catalog: { id: string; name: string }[], aliases: { alias: string; skillId: string }[]): Requirement[] {
  const names = [...p.openRoles.map((r) => r.module).filter((m): m is string => !!m), ...p.installedBase.map((b) => b.product)];
  const req = new Map<string, Requirement>();
  for (const n of names) {
    const id = mapSkill(n, catalog, aliases) ?? mapSkill(`SAP ${n}`, catalog, aliases);
    if (id) req.set(id, { skillId: id, levelRequired: 2, headcount: 1 });
  }
  return [...req.values()];
}

type Ctx = { weights: Weights; bench: Awaited<ReturnType<typeof loadBench>>; catalog: { id: string; name: string }[]; aliases: { alias: string; skillId: string }[] };

async function context(): Promise<Ctx> {
  const [{ weights }, bench, catalog, aliases] = await Promise.all([
    activeWeights(),
    loadBench(),
    prisma.skill.findMany({ select: { id: true, name: true } }),
    prisma.skillAlias.findMany({ select: { alias: true, skillId: true } }),
  ]);
  return { weights, bench, catalog, aliases };
}

export async function refreshAccount(accountId: string, now: Date, ctx?: Ctx) {
  const c = ctx ?? (await context());
  const a = await prisma.account.findUnique({
    where: { id: accountId },
    include: {
      facts: { include: { evidence: { select: { id: true } } } },
      _count: { select: { contacts: true, missions: true } },
    },
  });
  if (!a) return null;
  const facts: FactRow[] = a.facts.map((f) => ({ id: f.id, type: f.type, data: f.data as Record<string, unknown>, quote: f.quote, confidence: f.confidence, observedAt: f.observedAt, evidenceId: f.evidenceId }));
  const picture = computePicture(facts, now);
  const reqs = requirementsOfPicture(picture, c.catalog, c.aliases);
  const fit = reqs.length ? Math.max(0, ...c.bench.map((b) => skillFitScore(reqs, b.levels))) : 0;
  const [last30, prev90] = await Promise.all([
    prisma.evidence.count({ where: { accountId, publishedAt: { gte: new Date(now.getTime() - 30 * DAY) } } }),
    prisma.evidence.count({ where: { accountId, publishedAt: { gte: new Date(now.getTime() - 120 * DAY), lt: new Date(now.getTime() - 30 * DAY) } } }),
  ]);
  const heat = computeHeat({ picture, now, fit, accountStatus: a.status, contacts: a._count.contacts, pastMissions: a._count.missions, evidenceLast30: last30, evidencePrev90: prev90 }, c.weights);
  let category = a.companyCategory;
  if (!category && a.siren) {
    try {
      category = (await lookupCompany({ siren: a.siren }))[0]?.category ?? null;
    } catch {
      // the register is optional here
    }
  }
  await prisma.account.update({
    where: { id: accountId },
    data: {
      sapPicture: { ...picture, flags: heat.flags } as unknown as Prisma.InputJsonValue,
      pictureUpdatedAt: now,
      heat: facts.length ? heat.heat : null,
      heatBreakdown: heat.breakdown as unknown as Prisma.InputJsonValue,
      heatHistory: (facts.length ? pushHistory(a.heatHistory as { week: string; heat: number }[] | null, now, heat.heat) : []) as unknown as Prisma.InputJsonValue,
      companyCategory: category,
    },
  });
  return heat.heat;
}

/** Every account with at least one fact (the pressure and the momentum move with time). */
export async function refreshRadarAccounts(now: Date, ids?: string[]) {
  const ctx = await context();
  const accounts = ids ?? (await prisma.account.findMany({ where: { facts: { some: {} } }, select: { id: true } })).map((a) => a.id);
  for (const id of accounts) await refreshAccount(id, now, ctx);
  return accounts.length;
}
