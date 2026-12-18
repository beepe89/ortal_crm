// « Interroger le radar » (WO-011 §1): the model returns filters (radar-ask@1), the app runs them with Prisma over the
// radar's tables only. The filters travel in the URL, so a person can remove one without asking the model again.
import { prisma } from "@/lib/prisma";
import { extract } from "@/lib/llm";
import { RadarQuery, EMPTY_QUERY, PROMPT_VERSION, askPrompt, fakeAskDefault } from "@/lib/llm/prompts/radar-ask";
import { departmentOf } from "@/lib/market/geo";
import { regionOf, type RadarPicture } from "@/lib/radar/view";
import { endingWithin } from "@/lib/radar/picture";
import { PHASE_LABELS, PROJECT_TYPE_LABELS } from "@/lib/radar/labels";

const DAY = 86_400_000;
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export async function askRadar(question: string, now: Date) {
  const sectors = [...new Set((await prisma.account.findMany({ where: { facts: { some: {} }, sector: { not: null } }, select: { sector: true } })).map((a) => a.sector!))];
  const r = await extract(RadarQuery, question.slice(0, 500), { prompt: askPrompt(now.toISOString().slice(0, 10), sectors), promptVersion: PROMPT_VERSION, fakeDefault: fakeAskDefault });
  return r.data.refused ? { ...EMPTY_QUERY, refused: true, refusal: r.data.refusal ?? "Je ne peux répondre qu'aux questions sur le radar." } : r.data;
}

export const encodeQuery = (f: RadarQuery) => Buffer.from(JSON.stringify(f)).toString("base64url");
export function decodeQuery(s: string | undefined): RadarQuery | null {
  if (!s) return null;
  try {
    const r = RadarQuery.safeParse(JSON.parse(Buffer.from(s, "base64url").toString("utf8")));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Chips of « Ce que j'ai compris »: label and the query without that filter. */
export function queryChips(f: RadarQuery): { label: string; without: RadarQuery }[] {
  const chips: { label: string; without: RadarQuery }[] = [];
  const list = <K extends "regions" | "sectors" | "sizes" | "products" | "modules" | "phases" | "projectTypes">(k: K, label: (v: string) => string) => {
    for (const v of f[k] as string[]) chips.push({ label: label(v), without: { ...f, [k]: (f[k] as string[]).filter((x) => x !== v) } });
  };
  list("regions", (v) => `Région : ${v}`);
  list("sectors", (v) => `Secteur : ${v}`);
  list("sizes", (v) => `Taille : ${v}`);
  list("products", (v) => `Produit : ${v}`);
  list("modules", (v) => `Recrute : ${v}`);
  list("phases", (v) => `Phase : ${PHASE_LABELS[v] ?? v}`);
  list("projectTypes", (v) => `Projet : ${PROJECT_TYPE_LABELS[v] ?? v}`);
  if (f.heatMin !== null) chips.push({ label: `Chaleur ≥ ${f.heatMin}`, without: { ...f, heatMin: null } });
  if (f.heatMax !== null) chips.push({ label: `Chaleur ≤ ${f.heatMax}`, without: { ...f, heatMax: null } });
  if (f.contractEndWithinMonths !== null) chips.push({ label: `Contrat public finissant sous ${f.contractEndWithinMonths} mois`, without: { ...f, contractEndWithinMonths: null } });
  if (f.contractEndBy) chips.push({ label: `Contrat public finissant avant le ${f.contractEndBy.split("-").reverse().join("/")}`, without: { ...f, contractEndBy: null } });
  if (f.hiringWithinDays !== null) chips.push({ label: `Offre d'emploi SAP sur ${f.hiringWithinDays} jours`, without: { ...f, hiringWithinDays: null } });
  if (f.relation) chips.push({ label: f.relation === "CLIENT" ? "Clients" : "Prospects", without: { ...f, relation: null } });
  if (f.watched) chips.push({ label: "Comptes suivis", without: { ...f, watched: false } });
  return chips;
}

export type AskResult = { id: string; name: string; heat: number; reasons: string[] };

/** Runs the filters over radar accounts (accounts with at least one fact) and says why each one matches. */
export async function runRadarQuery(f: RadarQuery, userId: string, now: Date): Promise<AskResult[]> {
  if (f.refused) return [];
  const accounts = await prisma.account.findMany({
    where: { facts: { some: {} }, ...(f.relation ? { status: f.relation } : {}), ...(f.watched ? { watches: { some: { userId } } } : {}), ...(f.heatMin !== null ? { heat: { gte: f.heatMin } } : {}), ...(f.heatMax !== null ? { heat: { lte: f.heatMax } } : {}) },
    select: { id: true, name: true, heat: true, sector: true, city: true, companyCategory: true, sapPicture: true, facts: { where: { type: { in: ["HIRING", "CONTRACT"] } }, select: { type: true, data: true, observedAt: true } } },
    orderBy: { heat: { sort: "desc", nulls: "last" } },
  });
  const out: AskResult[] = [];
  for (const a of accounts) {
    const p = a.sapPicture as RadarPicture | null;
    const reasons: string[] = [];
    if (f.regions.length) {
      const r = regionOf(departmentOf(a.city));
      if (!r || !f.regions.includes(r as (typeof f.regions)[number])) continue;
      reasons.push(r);
    }
    if (f.sectors.length) {
      const s = fold(a.sector ?? "");
      if (!s || !f.sectors.some((x) => s.includes(fold(x)) || fold(x).includes(s))) continue;
      reasons.push(a.sector!);
    }
    if (f.sizes.length) {
      if (!a.companyCategory || !f.sizes.includes(a.companyCategory as (typeof f.sizes)[number])) continue;
      reasons.push(a.companyCategory);
    }
    if (f.products.length) {
      const has = p?.installedBase.filter((b) => f.products.some((x) => fold(b.product) === fold(x))) ?? [];
      if (!has.length) continue;
      reasons.push(has.map((b) => `${b.product}${b.status === "planned" ? " (prévu)" : ""}`).join(", "));
    }
    if (f.phases.length || f.projectTypes.length) {
      const pr = p?.project;
      if (!pr || (f.phases.length && !f.phases.includes(pr.phase as (typeof f.phases)[number])) || (f.projectTypes.length && !f.projectTypes.includes(pr.projectType as (typeof f.projectTypes)[number]))) continue;
      reasons.push(`Projet ${pr.label.toLowerCase()}`);
    }
    if (f.contractEndWithinMonths !== null || f.contractEndBy) {
      const ends = a.facts.filter((x) => x.type === "CONTRACT").map((x) => (x.data as { end?: string }).end).filter((e): e is string => !!e);
      const ok = ends.filter((e) => (f.contractEndWithinMonths === null || endingWithin(e, now, f.contractEndWithinMonths)) && (!f.contractEndBy || (e <= f.contractEndBy && e >= now.toISOString().slice(0, 10))));
      if (!ok.length) continue;
      reasons.push(`Contrat public jusqu'au ${ok.sort()[0].split("-").reverse().join("/")}`);
    }
    if (f.hiringWithinDays !== null || f.modules.length) {
      const days = f.hiringWithinDays ?? 90;
      const roles = a.facts.filter((x) => x.type === "HIRING" && now.getTime() - x.observedAt.getTime() <= days * DAY && (!f.modules.length || f.modules.some((m) => fold(String((x.data as { module?: string }).module ?? "")).includes(fold(m)))));
      if (!roles.length) continue;
      reasons.push(`${roles.length} offre${roles.length > 1 ? "s" : ""} SAP sur ${days} jours`);
    }
    out.push({ id: a.id, name: a.name, heat: a.heat ?? 0, reasons });
  }
  return out;
}
