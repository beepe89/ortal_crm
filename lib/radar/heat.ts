// Heat of an account (WO-009 §2): need, timing, fit, access, momentum, each 0..1, times versioned weights. Pure.
import type { AccountStatus } from "@prisma/client";
import { endingWithin, type Picture } from "@/lib/radar/picture";
import { PHASE_LABELS } from "@/lib/radar/labels";

export type Weights = { need: number; timing: number; fit: number; access: number; momentum: number };
export const DEFAULT_WEIGHTS: Weights = { need: 30, timing: 25, fit: 20, access: 15, momentum: 10 };
export const COMPONENTS = ["need", "timing", "fit", "access", "momentum"] as const;
export type Component = (typeof COMPONENTS)[number];

export type HeatPart = { key: Component; label: string; points: number; max: number; detail: string; value: number };
export type HeatInput = {
  picture: Picture;
  now: Date;
  fit: number; // best consultant fit 0..100 on the account's modules (lib/matching)
  accountStatus: AccountStatus;
  contacts: number;
  pastMissions: number;
  evidenceLast30: number;
  evidencePrev90: number;
};
export type Heat = { heat: number; breakdown: HeatPart[]; values: Record<Component, number>; flags: { renewal: boolean; subcontracting: boolean; client: boolean } };

const PHASE_TIMING: Record<string, number> = { TENDER: 1, SELECTION: 0.9, STUDY: 0.7, BUILD: 0.5, ROLLOUT: 0.4, HYPERCARE: 0.2, RUN: 0.1 };
const EARLY = new Set(["STUDY", "TENDER", "SELECTION"]);
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Components in 0..1 with their explanation; the weights only scale them. */
export function heatValues(i: HeatInput): { values: Record<Component, number>; details: Record<Component, string>; flags: Heat["flags"] } {
  const p = i.picture;
  const proj = p.project;
  const big = proj && ["MIGRATION", "ROLLOUT", "GREENFIELD", "CARVE_OUT", "UPGRADE"].includes(proj.projectType);
  const needProject = big ? (proj!.phase && EARLY.has(proj!.phase) ? 0.85 : proj!.phase && ["HYPERCARE", "RUN"].includes(proj!.phase) ? 0.15 : 0.6) : proj ? 0.35 : 0;
  const needRoles = p.openRoles.length ? Math.min(0.7, 0.35 + 0.1 * p.openRoles.length) : 0;
  const need = clamp(Math.max(p.pressure.level, needProject, needRoles));
  const needDetail = need === p.pressure.level && p.pressure.level > 0 ? p.pressure.label : need === needProject && proj ? `projet ${proj.label.toLowerCase()}` : needRoles ? `${p.openRoles.length} recrutement${p.openRoles.length > 1 ? "s" : ""} SAP en 90 jours` : "aucun besoin identifié";

  const renewal = p.contracts.some((c) => endingWithin(c.end, i.now, 12));
  const phaseT = proj?.phase ? PHASE_TIMING[proj.phase] ?? 0 : 0;
  const startSoon = proj?.startDate ? (() => {
    const s = new Date(`${proj.startDate!.slice(0, 7)}-01T00:00:00Z`).getTime();
    return s >= i.now.getTime() - 31 * 86_400_000 && s <= i.now.getTime() + 183 * 86_400_000;
  })() : false;
  const timing = clamp(phaseT + (renewal ? 0.4 : 0) + (startSoon ? 0.2 : 0));
  const timingDetail = [proj?.phase ? `phase ${PHASE_LABELS[proj.phase]?.toLowerCase() ?? proj.phase}` : null, renewal ? "contrat public à renouveler sous 12 mois" : null, startSoon ? "démarrage sous 6 mois" : null].filter(Boolean).join(", ") || "pas d'échéance connue";

  const fit = clamp(i.fit / 100);
  const subcontracting = p.integrators.length > 0;
  const client = i.accountStatus === "CLIENT" || i.pastMissions > 0;
  const accessBase = client ? 1 : i.contacts > 0 ? 0.6 : i.accountStatus === "PROSPECT" ? 0.4 : 0.3;
  const access = clamp(accessBase - (subcontracting ? 0.3 : 0));
  const accessDetail = [client ? "déjà client" : i.contacts ? `${i.contacts} contact${i.contacts > 1 ? "s" : ""} dans le CRM` : "aucun contact", subcontracting ? `intégrateur en place (${p.integrators.map((x) => x.partner).join(", ")}) : voie de sous-traitance` : null].filter(Boolean).join(", ");

  const baseline = Math.max(1, i.evidencePrev90 / 3);
  const momentum = clamp(i.evidenceLast30 / baseline / 2);
  const momentumDetail = `${i.evidenceLast30} élément${i.evidenceLast30 > 1 ? "s" : ""} en 30 jours, ${i.evidencePrev90} sur les 90 précédents`;

  return {
    values: { need, timing, fit, access, momentum },
    details: { need: needDetail, timing: timingDetail, fit: i.fit ? `meilleur profil à ${i.fit} %` : "aucun profil sur ces modules", access: accessDetail, momentum: momentumDetail },
    flags: { renewal, subcontracting, client },
  };
}

const LABELS: Record<Component, string> = { need: "Besoin", timing: "Calendrier", fit: "Adéquation au bench", access: "Accès", momentum: "Dynamique" };

export function computeHeat(i: HeatInput, w: Weights = DEFAULT_WEIGHTS): Heat {
  const { values, details, flags } = heatValues(i);
  const breakdown = COMPONENTS.map((k) => ({ key: k, label: LABELS[k], value: Math.round(values[k] * 100) / 100, max: w[k], points: Math.round(values[k] * w[k]), detail: details[k] }));
  return { heat: Math.min(100, breakdown.reduce((t, b) => t + b.points, 0)), breakdown, values, flags };
}

/** ISO week label, e.g. "2026-W51". */
export function isoWeekOf(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86_400_000 + 1) / 7);
  return `${y}-W${String(week).padStart(2, "0")}`;
}

/** Weekly history for the sparkline: this week's value replaced or appended, last 12 kept. */
export function pushHistory(history: { week: string; heat: number }[] | null | undefined, now: Date, heat: number) {
  const week = isoWeekOf(now);
  const h = (history ?? []).filter((x) => x.week !== week);
  return [...h, { week, heat }].sort((a, b) => a.week.localeCompare(b.week)).slice(-12);
}
