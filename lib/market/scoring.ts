// Signal score 0–100 with a visible breakdown (spec F5 step 7). Pure: the pipeline and the tests feed it.
import { freeCapacity, availableFrom, type StaffingLoad } from "@/lib/availability";
import { skillFitScore, type Requirement } from "@/lib/matching";
import type { AccountStatus, PosterType, SignalKind } from "@prisma/client";

export type BenchConsultant = { id: string; name: string; levels: Map<string, number>; staffings: StaffingLoad[] };
export type ScorePart = { key: string; label: string; points: number; max: number; detail: string };
export type Compatible = { consultantId: string; name: string; fit: number; freeAtStart: number; availableFrom: string | null };

const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const monthFr = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** Consultants whose skills fit at least 50 %, with their free capacity in the start month. */
export function compatibleConsultants(requirements: Requirement[], bench: BenchConsultant[], start: Date, today: Date): Compatible[] {
  if (!requirements.length) return [];
  return bench
    .map((c) => {
      const from = availableFrom(c.staffings, today);
      return {
        consultantId: c.id,
        name: c.name,
        fit: skillFitScore(requirements, c.levels),
        freeAtStart: freeCapacity(c.staffings, monthStart(start)),
        availableFrom: from ? from.toISOString().slice(0, 10) : null,
      };
    })
    .filter((c) => c.fit >= 50)
    .sort((a, b) => b.fit - a.fit || b.freeAtStart - a.freeAtStart || a.name.localeCompare(b.name));
}

export function scoreSignal(input: {
  requirements: Requirement[];
  bench: BenchConsultant[];
  start: Date | null;
  kind: SignalKind;
  posterTypes: PosterType[];
  lastSeenAt: Date;
  accountStatus: AccountStatus | null;
  today: Date;
}): { score: number; breakdown: ScorePart[]; compatible: Compatible[] } {
  const start = input.start && input.start > input.today ? input.start : input.today;
  const compatible = compatibleConsultants(input.requirements, input.bench, start, input.today);
  const bestFit = input.requirements.length ? Math.max(0, ...input.bench.map((c) => skillFitScore(input.requirements, c.levels))) : 0;

  // availability of the fitting consultants in the start month (≥ 50 % free), else within two months
  const freeNow = compatible.filter((c) => c.freeAtStart >= 50);
  const later = compatible.filter((c) => c.availableFrom && new Date(c.availableFrom) <= new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 2, 1)));
  const availability = freeNow.length ? 25 : later.length ? 15 : compatible.length ? 5 : 0;

  const poster = input.kind === "INTERMEDIARY"
    ? input.posterTypes.includes("IT_SERVICES") ? 8 : 5
    : input.posterTypes.includes("END_CLIENT") ? 15 : 10;
  const age = Math.floor((input.today.getTime() - input.lastSeenAt.getTime()) / 86_400_000);
  const freshness = age <= 2 ? 10 : age <= 7 ? 7 : age <= 14 ? 4 : age <= 30 ? 2 : 0;
  const relation = input.accountStatus === "CLIENT" ? 10 : input.accountStatus === "PROSPECT" ? 6 : input.accountStatus ? 4 : 2;

  const breakdown: ScorePart[] = [
    { key: "fit", label: "Adéquation au bench", points: Math.round((bestFit * 40) / 100), max: 40, detail: input.requirements.length ? `meilleur profil à ${bestFit} %` : "aucune compétence du catalogue" },
    { key: "availability", label: "Disponibilité au démarrage", points: availability, max: 25, detail: freeNow.length ? `${freeNow.length} consultant${freeNow.length > 1 ? "s" : ""} libre${freeNow.length > 1 ? "s" : ""} en ${monthFr(start)}` : later.length ? "libre dans les deux mois" : compatible.length ? "consultants compatibles staffés" : "aucun consultant compatible" },
    { key: "poster", label: "Type d'annonceur", points: poster, max: 15, detail: input.kind === "INTERMEDIARY" ? (poster === 8 ? "ESN" : "cabinet de recrutement") : poster === 15 ? "client final" : "annonceur non identifié" },
    { key: "freshness", label: "Fraîcheur", points: freshness, max: 10, detail: age <= 0 ? "vue aujourd'hui" : `dernière offre il y a ${age} j` },
    { key: "relation", label: "Relation existante", points: relation, max: 10, detail: input.accountStatus === "CLIENT" ? "déjà client" : input.accountStatus === "PROSPECT" ? "prospect connu" : input.accountStatus ? "compte existant" : "entreprise inconnue" },
  ];
  return { score: Math.min(100, breakdown.reduce((s, p) => s + p.points, 0)), breakdown, compatible };
}
