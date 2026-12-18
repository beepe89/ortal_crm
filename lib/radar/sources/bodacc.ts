// BODACC (DILA) — sales of business, collective procedures, mergers. Open data API (Opendatasoft), Licence Ouverte 2.0,
// free. Queried only for SIRENs already in the radar (accounts with at least one SAP fact). Checked live on 2026-12-18.
import { getJson } from "@/lib/radar/http";
import { demoShift, readRadarFixtures } from "@/lib/radar/fixtures";
import { LICENCES, type Collector, type RawEvidence } from "@/lib/radar/types";

const BASE = "https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records";
const FAMILIES = ["vente", "collective", "modification"];
// a « modification » notice counts only when it is a restructuring
const RESTRUCTURING = /fusion|absorption|scission|apport partiel|transmission universelle|transfert|cession|changement de (?:dénomination|forme)/i;

export type BodaccRecord = {
  id: string; dateparution: string; familleavis: string; familleavis_lib: string; commercant: string | null; registre: string[] | string | null;
  ville?: string | null; url_complete?: string | null; acte?: string | null; modificationsgenerales?: string | null; jugement?: string | null;
};

/** SIRENs the fake was asked about (tests assert BODACC is queried only for radar companies). */
export const bodaccQueriedSirens: string[] = [];

const descr = (json: string | null | undefined): string[] => {
  if (!json || json === "None") return [];
  try {
    const o = JSON.parse(json) as Record<string, unknown>;
    // descriptive fields only (no list of persons)
    return Object.entries(o).filter(([k]) => /descriptif|nature|famille|type|categorie|origine/i.test(k)).map(([k, v]) => `${k} : ${typeof v === "string" ? v : JSON.stringify(v)}`);
  } catch {
    return [];
  }
};

export function mapBodacc(r: BodaccRecord): RawEvidence | null {
  const regs = Array.isArray(r.registre) ? r.registre : r.registre ? [r.registre] : [];
  const siren = regs.map((x) => x.replace(/\s/g, "")).find((x) => /^\d{9}$/.test(x)) ?? null;
  const details = [...descr(r.acte), ...descr(r.modificationsgenerales), ...descr(r.jugement)];
  const rawText = [`${r.familleavis_lib} — ${r.commercant ?? ""}`, r.ville && `Ville : ${r.ville}`, ...details].filter(Boolean).join("\n");
  if (r.familleavis === "modification" && !RESTRUCTURING.test(rawText)) return null;
  return {
    source: "BODACC", externalId: r.id, url: r.url_complete ?? `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${r.id}`,
    title: `${r.familleavis_lib} — ${r.commercant ?? siren ?? ""}`.slice(0, 300), publishedAt: new Date(`${r.dateparution}T00:00:00Z`),
    rawText, licence: LICENCES.ETALAB, companyName: r.commercant, siren,
  };
}

export const bodacc: Collector = {
  kind: "BODACC",
  async collect(_source, since, ctx) {
    const sirens = [...new Set(await ctx.radarSirens())];
    if (!sirens.length) return [];
    let rows: BodaccRecord[] = [];
    if (ctx.demo) {
      bodaccQueriedSirens.push(...sirens);
      const all = readRadarFixtures<BodaccRecord>("bodacc", "results");
      const shift = demoShift(all.map((r) => new Date(r.dateparution)), ctx.now);
      rows = all
        .map((r) => ({ ...r, dateparution: shift(new Date(r.dateparution)).toISOString().slice(0, 10) }))
        .filter((r) => (Array.isArray(r.registre) ? r.registre : [r.registre ?? ""]).some((x) => sirens.includes(String(x).replace(/\s/g, ""))) && FAMILIES.includes(r.familleavis));
    } else {
      for (let i = 0; i < sirens.length; i += 20) {
        const batch = sirens.slice(i, i + 20).map((s) => `registre="${s}"`).join(" or ");
        const where = `(${batch}) and familleavis in (${FAMILIES.map((f) => `"${f}"`).join(",")}) and dateparution >= "${since.toISOString().slice(0, 10)}"`;
        const page = await getJson<{ results: BodaccRecord[] }>(`${BASE}?where=${encodeURIComponent(where)}&order_by=dateparution%20desc&limit=100`);
        rows.push(...page.results);
      }
    }
    return rows.filter((r) => new Date(r.dateparution) >= since).map(mapBodacc).filter((e): e is RawEvidence => !!e);
  },
};
