// Monthly refit of the heat weights (WO-011 §2): plain logistic regression on the heat components at the time an
// account was acted upon (lead file converted or opportunity won = 1, file discarded = 0). It only proposes a new
// version; an ADMIN applies or rejects it on /radar/weights.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { COMPONENTS, DEFAULT_WEIGHTS, type Component, type Weights } from "@/lib/radar/heat";
import { activeWeights, refreshRadarAccounts } from "@/lib/radar/account";
import type { JobStats } from "@/lib/jobs/run";

export const MIN_SAMPLE = 30;

/** Gradient descent with a small L2 penalty; features in 0..1. Pure, tested. */
export function fitLogistic(X: number[][], y: number[], opts: { iters?: number; lr?: number; l2?: number } = {}) {
  const iters = opts.iters ?? 3000, lr = opts.lr ?? 0.5, l2 = opts.l2 ?? 0.01;
  const d = X[0]?.length ?? 0;
  const w = new Array(d).fill(0);
  let b = 0;
  const sig = (z: number) => 1 / (1 + Math.exp(-z));
  for (let it = 0; it < iters; it++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < X.length; i++) {
      const p = sig(X[i].reduce((t, x, j) => t + x * w[j], b));
      const e = p - y[i];
      for (let j = 0; j < d; j++) gw[j] += e * X[i][j];
      gb += e;
    }
    for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / X.length + l2 * w[j]);
    b -= lr * (gb / X.length);
  }
  const predict = (x: number[]) => sig(x.reduce((t, v, j) => t + v * w[j], b));
  const accuracy = X.length ? X.filter((x, i) => (predict(x) >= 0.5 ? 1 : 0) === y[i]).length / X.length : 0;
  return { w, b, accuracy };
}

/** Coefficients → weights summing to 100: a component that does not help keeps a floor of 5. Pure. */
export function weightsFromCoefficients(coef: number[]): Weights {
  const pos = coef.map((c) => Math.max(0, c));
  const total = pos.reduce((t, c) => t + c, 0);
  const floor = 5, free = 100 - floor * COMPONENTS.length;
  const raw = COMPONENTS.map((_, i) => floor + (total > 0 ? (pos[i] / total) * free : free / COMPONENTS.length));
  const rounded = raw.map((x) => Math.round(x));
  rounded[rounded.indexOf(Math.max(...rounded))] += 100 - rounded.reduce((t, x) => t + x, 0);
  return Object.fromEntries(COMPONENTS.map((k, i) => [k, rounded[i]])) as Weights;
}

/** Labelled examples: converted (or won) lead files = 1, discarded = 0, with their heat components. */
export async function refitSamples() {
  const files = await prisma.leadFile.findMany({
    where: { status: { in: ["CONVERTED", "DISCARDED"] }, heatValuesAtCreation: { not: undefined } },
    select: { status: true, heatValuesAtCreation: true, opportunity: { select: { stage: true } } },
  });
  return files
    .filter((f) => f.heatValuesAtCreation && typeof f.heatValuesAtCreation === "object")
    .map((f) => {
      const v = f.heatValuesAtCreation as Partial<Record<Component, number>>;
      return { x: COMPONENTS.map((k) => Number(v[k] ?? 0)), y: f.status === "CONVERTED" && f.opportunity?.stage !== "LOST" ? 1 : 0 };
    });
}

export async function runRadarRefit(_now: Date): Promise<JobStats> {
  const samples = await refitSamples();
  const positives = samples.filter((s) => s.y === 1).length;
  if (samples.length < MIN_SAMPLE || positives === 0 || positives === samples.length) {
    return { sample: samples.length, positives, proposed: 0, note: `pas assez de recul (${samples.length} comptes étiquetés, il en faut ${MIN_SAMPLE} avec des deux issues)` };
  }
  const fit = fitLogistic(samples.map((s) => s.x), samples.map((s) => s.y));
  const proposed = weightsFromCoefficients(fit.w);
  const current = (await activeWeights()).weights;
  const version = ((await prisma.radarWeights.aggregate({ _max: { version: true } }))._max.version ?? 0) + 1;
  await prisma.radarWeights.updateMany({ where: { status: "PROPOSED" }, data: { status: "RETIRED" } });
  const changes = COMPONENTS.map((k) => `${k} ${current[k]} → ${proposed[k]}`).join(", ");
  await prisma.radarWeights.create({
    data: { version, weights: proposed as unknown as Prisma.InputJsonValue, status: "PROPOSED", sampleSize: samples.length, notes: `Régression logistique sur ${samples.length} comptes (${positives} convertis), précision ${Math.round(fit.accuracy * 100)} %. ${changes}.` },
  });
  return { sample: samples.length, positives, proposed: 1, version, accuracy: Math.round(fit.accuracy * 100) };
}

export class WeightsError extends Error {}

/** ADMIN: applies a proposed version (the active one is retired) and recomputes every radar account. */
export async function applyWeights(id: string, userId: string) {
  const w = await prisma.radarWeights.findUnique({ where: { id } });
  if (!w || w.status !== "PROPOSED") throw new WeightsError("Seule une proposition en attente peut être appliquée.");
  await prisma.$transaction([
    prisma.radarWeights.updateMany({ where: { status: "ACTIVE" }, data: { status: "RETIRED" } }),
    prisma.radarWeights.update({ where: { id }, data: { status: "ACTIVE", appliedAt: new Date(), appliedById: userId } }),
  ]);
  await audit(userId, "radar.weights_apply", { type: "RadarWeights", id }, { version: w.version, weights: w.weights as Prisma.InputJsonValue });
  return refreshRadarAccounts(new Date());
}

export async function rejectWeights(id: string, userId: string) {
  const r = await prisma.radarWeights.updateMany({ where: { id, status: "PROPOSED" }, data: { status: "REJECTED" } });
  if (r.count !== 1) throw new WeightsError("Seule une proposition en attente peut être rejetée.");
  await audit(userId, "radar.weights_reject", { type: "RadarWeights", id }, {});
}

export { DEFAULT_WEIGHTS };
