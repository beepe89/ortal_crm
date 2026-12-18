// SAP picture of an account (WO-009 §1), from its facts. Pure: the caller loads the facts.
import type { FactType } from "@prisma/client";
import { companyKey } from "@/lib/market/normalize";
import { PHASE_LABELS, PROJECT_TYPE_LABELS } from "@/lib/radar/labels";

export type FactRow = {
  id: string;
  type: FactType;
  data: Record<string, unknown>;
  quote: string;
  confidence: number;
  observedAt: Date;
  evidenceId: string;
};

type Line = { evidenceIds: string[]; lastSeen: string };
export type Picture = {
  installedBase: ({ product: string; version: string | null; confidence: number; status: "in_use" | "planned" } & Line)[];
  project: ({ projectType: string; phase: string | null; startDate: string | null; endDate: string | null; label: string } & Line) | null;
  integrators: ({ partner: string; role: string | null } & Line)[];
  contracts: ({ object: string | null; amount: number | null; start: string | null; end: string | null; holder: string | null; holderSiren: string | null } & Line)[];
  openRoles: ({ module: string | null; role: string | null; contractType: string | null } & Line)[];
  triggers: ({ trigger: string } & Line)[];
  pressure: { ecc: boolean; s4: "none" | "planned" | "live"; level: number; label: string; monthsToEndOf2027: number };
  contradictions: string[];
};

const DAY = 86_400_000;
export const ECC_MAINSTREAM_END = new Date(Date.UTC(2027, 11, 31));
const day = (d: Date) => d.toISOString().slice(0, 10);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const LIVE_PHASES = new Set(["HYPERCARE", "RUN"]);
const PHASE_ORDER = ["STUDY", "TENDER", "SELECTION", "BUILD", "ROLLOUT", "HYPERCARE", "RUN"];

function group<T>(facts: FactRow[], key: (f: FactRow) => string | null, make: (fs: FactRow[]) => T): (T & Line)[] {
  const m = new Map<string, FactRow[]>();
  for (const f of facts) {
    const k = key(f);
    if (k) m.set(k, [...(m.get(k) ?? []), f]);
  }
  return [...m.values()].map((fs) => {
    const sorted = [...fs].sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
    return { ...make(sorted), evidenceIds: [...new Set(sorted.map((f) => f.evidenceId))], lastSeen: day(sorted[0].observedAt) };
  });
}

/** Months from `now` to the end of ECC mainstream maintenance (end of 2027), at least 0. */
export const monthsToEcc2027 = (now: Date) => Math.max(0, (ECC_MAINSTREAM_END.getUTCFullYear() - now.getUTCFullYear()) * 12 + (ECC_MAINSTREAM_END.getUTCMonth() - now.getUTCMonth()));

export function computePicture(facts: FactRow[], now: Date): Picture {
  const of = (t: FactType) => facts.filter((f) => f.type === t);
  const projects = of("PROJECT");
  const s4Live = projects.some((p) => p.data.projectType === "MIGRATION" && LIVE_PHASES.has(String(p.data.phase)));
  const s4Project = projects.some((p) => p.data.projectType === "MIGRATION");

  // products: confidence grows with the number and freshness of the evidence (half-life one year)
  const installedBase = group(of("SAP_PRODUCT"), (f) => str(f.data.product), (fs) => {
    const product = str(fs[0].data.product)!;
    const confidence = 1 - fs.reduce((p, f) => p * (1 - f.confidence * 0.5 ** ((now.getTime() - f.observedAt.getTime()) / (365 * DAY))), 1);
    const version = fs.map((f) => str(f.data.version)).find(Boolean) ?? null;
    const status: "in_use" | "planned" = product === "S/4HANA" && !s4Live && (s4Project || fs.every((f) => /migr|bascul|vers S\/4|passage/i.test(f.quote))) ? "planned" : "in_use";
    return { product, version, confidence: Math.round(confidence * 100) / 100, status };
  }).sort((a, b) => b.confidence - a.confidence);

  // current project: the latest stated one (ties: the most advanced phase)
  const latest = [...projects].sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime() || PHASE_ORDER.indexOf(String(b.data.phase)) - PHASE_ORDER.indexOf(String(a.data.phase)))[0];
  const sameProject = latest ? projects.filter((p) => p.data.projectType === latest.data.projectType) : [];
  const project = latest
    ? {
        projectType: String(latest.data.projectType),
        phase: str(latest.data.phase),
        startDate: sameProject.map((p) => str(p.data.startDate)).find(Boolean) ?? null,
        endDate: sameProject.map((p) => str(p.data.endDate)).find(Boolean) ?? null,
        label: [PROJECT_TYPE_LABELS[String(latest.data.projectType)] ?? latest.data.projectType, latest.data.phase ? PHASE_LABELS[String(latest.data.phase)] ?? latest.data.phase : null].filter(Boolean).join(" · "),
        evidenceIds: [...new Set(sameProject.map((p) => p.evidenceId))],
        lastSeen: day(latest.observedAt),
      }
    : null;

  const integrators = group(of("PARTNER"), (f) => (str(f.data.partner) ? companyKey(String(f.data.partner)) : null), (fs) => ({ partner: str(fs[0].data.partner)!, role: str(fs[0].data.role) }));
  const contracts = group(of("CONTRACT"), (f) => `${str(f.data.start) ?? ""}|${num(f.data.amount) ?? ""}|${f.evidenceId}`, (fs) => {
    const d = fs[0].data;
    return { object: str(d.object), amount: num(d.amount), start: str(d.start), end: str(d.end), holder: str(d.holder), holderSiren: str(d.holderSiren) };
  }).sort((a, b) => (a.end ?? "9999").localeCompare(b.end ?? "9999"));
  const openRoles = group(of("HIRING").filter((f) => now.getTime() - f.observedAt.getTime() <= 90 * DAY), (f) => `${str(f.data.module) ?? ""}|${str(f.data.role) ?? ""}`, (fs) => ({ module: str(fs[0].data.module), role: str(fs[0].data.role), contractType: str(fs[0].data.contractType) }));
  const triggers = group(of("TRIGGER"), (f) => str(f.data.trigger), (fs) => ({ trigger: str(fs[0].data.trigger)! }));

  // migration pressure: ECC known and no S/4HANA → rises as the end of 2027 approaches
  const ecc = installedBase.some((p) => p.product === "ECC");
  const s4: Picture["pressure"]["s4"] = s4Live ? "live" : installedBase.some((p) => p.product === "S/4HANA") || s4Project ? "planned" : "none";
  const months = monthsToEcc2027(now);
  const urgency = Math.min(1, Math.max(0.35, 1 - months / 36));
  const level = s4 === "live" ? 0 : ecc && s4 === "none" ? urgency : ecc ? Math.round(urgency * 0.6 * 100) / 100 : s4 === "planned" ? 0.4 : 0.2;
  const horizons = "fin de la maintenance standard d'ECC fin 2027, maintenance étendue jusqu'à fin 2030, option jusqu'en 2033";
  const label =
    s4 === "live" ? "Déjà sur S/4HANA : pas de pression de migration"
      : ecc && s4 === "none" ? `ECC sans signal S/4HANA : ${months} mois avant la ${horizons}`
        : ecc ? `Migration vers S/4HANA engagée ; ${horizons}`
          : s4 === "planned" ? "Projet S/4HANA sans base installée connue"
            : "Base installée inconnue";

  // contradictions are shown, not hidden
  const contradictions: string[] = [];
  const liveP = projects.find((p) => p.data.projectType === "MIGRATION" && LIVE_PHASES.has(String(p.data.phase)));
  const laterTender = liveP && projects.find((p) => p.data.projectType === "MIGRATION" && ["STUDY", "TENDER", "SELECTION"].includes(String(p.data.phase)) && p.observedAt > liveP.observedAt);
  if (laterTender) contradictions.push(`Migration annoncée en production le ${day(liveP!.observedAt)}, mais un élément plus récent (${day(laterTender.observedAt)}) la décrit en ${PHASE_LABELS[String(laterTender.data.phase)]?.toLowerCase()}.`);
  for (const p of installedBase) {
    const versions = [...new Set(of("SAP_PRODUCT").filter((f) => f.data.product === p.product).map((f) => str(f.data.version)).filter(Boolean))];
    if (versions.length > 1) contradictions.push(`${p.product} : versions différentes selon les sources (${versions.join(", ")}).`);
  }
  const types = [...new Set(projects.filter((p) => now.getTime() - p.observedAt.getTime() <= 90 * DAY).map((p) => String(p.data.projectType)))].filter((t) => t !== "RUN_AMS" && t !== "OTHER");
  if (types.length > 1) contradictions.push(`Plusieurs projets décrits sur 90 jours : ${types.map((t) => PROJECT_TYPE_LABELS[t] ?? t).join(", ")}.`);

  return { installedBase, project, integrators, contracts, openRoles, triggers, pressure: { ecc, s4, level, label, monthsToEndOf2027: months }, contradictions };
}

/** Contracts ending within `months` of now (renewals). */
export const endingWithin = (end: string | null, now: Date, months: number) => {
  if (!end) return false;
  const e = new Date(`${end.slice(0, 10)}T00:00:00Z`).getTime();
  return e >= now.getTime() && e <= Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, now.getUTCDate());
};
