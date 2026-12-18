// DECP — awarded public contracts (amount, notification date, duration, holder). WO-008 named the consolidated daily
// Parquet of data.gouv.fr (266 MB; its REST API is subscription-only). Used instead, after a live check on 2026-12-18:
// the open-data API of data.economie.gouv.fr (Licence Ouverte), datasets decp-2022-marches-valides (current format)
// and decp-v3-marches-valides (2019 format), filtered with `objet like "%SAP%"`.
import { relevantText, sirenOf } from "@/lib/radar/terms";
import { getJson } from "@/lib/radar/http";
import { readRadarFixtures } from "@/lib/radar/fixtures";
import { productsIn } from "@/lib/radar/products";
import { LICENCES, type Collector, type RawEvidence } from "@/lib/radar/types";

const BASE = "https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets";
const DATASETS = ["decp-2022-marches-valides", "decp-v3-marches-valides"];

export type DecpRecord = {
  id: string; objet: string; acheteur_id: string | number | null; acheteur_nom?: string | null; titulaire_id_1: string | number | null; titulaire_typeidentifiant_1?: string | null;
  montant: string | number | null; datenotification: string | null; dureemois: string | number | null; datepublicationdonnees?: string | null;
  codecpv?: string | null; lieuexecution_code?: string | null; dureemoismodification?: string | number | null; objetmodification?: string | null;
};

const num = (v: unknown) => (v === null || v === undefined || v === "CDL" || v === "" ? null : Number(v));
const addMonths = (d: Date, m: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m, d.getUTCDate()));

export function mapDecp(r: DecpRecord, dataset = "decp"): RawEvidence | null {
  if (!r.datenotification || !r.objet || !relevantText(String(r.objet))) return null;
  const start = new Date(`${r.datenotification.slice(0, 10)}T00:00:00Z`);
  // a renewal or extension (« reconduction ») replaces the initial duration
  const months = num(r.dureemoismodification) ?? num(r.dureemois);
  const end = months ? addMonths(start, months) : null;
  const amount = num(r.montant);
  const holderSiren = r.titulaire_typeidentifiant_1 && r.titulaire_typeidentifiant_1 !== "SIRET" ? null : sirenOf(r.titulaire_id_1);
  const rawText = [
    r.objet,
    r.objetmodification && r.objetmodification !== "CDL" ? `Modification : ${r.objetmodification}` : null,
    amount !== null ? `Montant : ${amount.toLocaleString("fr-FR")} €` : null,
    `Notification : ${start.toISOString().slice(0, 10)}`,
    months ? `Durée : ${months} mois` : null,
    r.titulaire_id_1 ? `Titulaire : ${r.titulaire_id_1}` : null,
    r.acheteur_id ? `Acheteur : ${r.acheteur_id}` : null,
    r.codecpv ? `CPV : ${r.codecpv}` : null,
  ].filter(Boolean).join("\n");
  const products = productsIn(r.objet);
  return {
    source: "DECP", externalId: `${dataset}:${r.id}:${r.acheteur_id ?? ""}`, url: `https://data.economie.gouv.fr/explore/dataset/${dataset}/table/?q=${encodeURIComponent(r.id)}`,
    title: r.objet.slice(0, 300), publishedAt: start, rawText, licence: LICENCES.ETALAB,
    companyName: r.acheteur_nom ?? null, siren: sirenOf(r.acheteur_id),
    facts: [
      {
        type: "CONTRACT",
        data: { object: r.objet, amount, start: start.toISOString().slice(0, 10), end: end?.toISOString().slice(0, 10) ?? null, durationMonths: months, holderSiren, holder: null, public: true },
        quote: r.objet, confidence: 1, observedAt: start,
      },
      ...products.map((product) => ({ type: "SAP_PRODUCT" as const, data: { product, version: null }, quote: r.objet, confidence: 0.8, observedAt: start })),
    ],
  };
}

export const decp: Collector = {
  kind: "DECP",
  async collect(source, since, ctx) {
    const out: RawEvidence[] = [];
    if (ctx.demo) {
      const rows = readRadarFixtures<DecpRecord>("decp", "results");
      // demo contracts keep their notification dates (the renewals view depends on them)
      for (const r of rows) {
        const e = mapDecp(r, "decp-demo");
        if (e) out.push(e);
      }
      return out;
    }
    const sinceDay = since.toISOString().slice(0, 10);
    for (const ds of DATASETS) {
      // decp-v3 stores the date as text and refuses any comparison on it (HTTP 400, checked live): both datasets hold
      // only a few hundred SAP contracts, so the date is filtered here
      for (let offset = 0; offset < 2000; offset += 100) {
        const where = `objet like "%SAP%"`;
        const page = await getJson<{ results: DecpRecord[] }>(`${BASE}/${ds}/records?where=${encodeURIComponent(where)}&order_by=datepublicationdonnees%20desc&limit=100&offset=${offset}`);
        for (const r of page.results) {
          if (String(r.datepublicationdonnees ?? r.datenotification ?? "") < sinceDay) continue;
          const e = mapDecp(r, ds);
          if (e) out.push(e);
        }
        if (page.results.length < 100) break;
      }
    }
    return out;
  },
};
