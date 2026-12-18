// BOAMP (DILA) — French public tenders and award notices. Open data API (Opendatasoft Explore v2.1), Licence Ouverte.
// Checked live on 2026-12-18: full text is noisy, the buyer's SIRET sits in the eForms data (cac:PartyLegalEntity).
import { DEFAULT_TERMS, relevantText, sirenOf } from "@/lib/radar/terms";
import { getJson } from "@/lib/radar/http";
import { demoShift, readRadarFixtures } from "@/lib/radar/fixtures";
import { LICENCES, type Collector, type RawEvidence } from "@/lib/radar/types";

const BASE = "https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records";

export type BoampRecord = {
  idweb: string; objet: string; nomacheteur: string | null; dateparution: string; nature: string | null; nature_libelle: string | null;
  url_avis: string | null; donnees: string | null; titulaire: string[] | string | null; descripteur_libelle?: string[] | null; datelimitereponse?: string | null;
};

// descriptive text only: never contact names, phones or emails
const TEXT_KEYS = /(description|objet|object|title|titre|intitule|note|libelle)$/i;
const PERSONAL = /(contact|person|telephone|telefax|mail|fax|signatory)/i;

function walk(node: unknown, pathKeys: string[], out: { texts: string[]; ids: string[] }) {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) return node.forEach((n) => walk(n, pathKeys, out));
  if (typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, [...pathKeys, k], out);
    return;
  }
  const key = pathKeys[pathKeys.length - 1] ?? "";
  const parent = pathKeys[pathKeys.length - 2] ?? "";
  const text = String(node);
  if (pathKeys.some((p) => PERSONAL.test(p))) return;
  if (/CompanyID/i.test(key) || /CompanyID/i.test(parent)) {
    const id = text.replace(/\s/g, "");
    if (/^\d{14}$/.test(id)) out.ids.push(id);
    return;
  }
  if ((TEXT_KEYS.test(key) || (key === "#text" && TEXT_KEYS.test(parent))) && text.length > 3 && !/^\d+$/.test(text)) out.texts.push(text.trim());
}

/** One BOAMP record → evidence, or null when it does not speak of SAP software (or of an extra term). */
export function mapBoamp(r: BoampRecord, extraTerms: string[] = []): RawEvidence | null {
  const out = { texts: [] as string[], ids: [] as string[] };
  if (r.donnees) {
    try {
      walk(JSON.parse(r.donnees), [], out);
    } catch {
      // older notices: no structured data, the object is enough
    }
  }
  const holders = Array.isArray(r.titulaire) ? r.titulaire : r.titulaire ? [r.titulaire] : [];
  const rawText = [
    r.objet,
    r.nature_libelle && `Nature : ${r.nature_libelle}`,
    r.nomacheteur && `Acheteur : ${r.nomacheteur}`,
    r.descripteur_libelle?.length && `Descripteurs : ${r.descripteur_libelle.join(", ")}`,
    holders.length && `Titulaire : ${holders.join(", ")}`,
    r.datelimitereponse && `Date limite de réponse : ${r.datelimitereponse.slice(0, 10)}`,
    ...[...new Set(out.texts)].filter((t) => t !== r.objet).slice(0, 40),
  ].filter(Boolean).join("\n");
  if (!relevantText(rawText, extraTerms)) return null;
  return {
    source: "BOAMP", externalId: r.idweb, url: r.url_avis ?? `https://www.boamp.fr/pages/avis/?q=idweb:${r.idweb}`,
    title: r.objet.slice(0, 300), publishedAt: new Date(`${r.dateparution}T00:00:00Z`), rawText: rawText.slice(0, 20_000),
    licence: LICENCES.ETALAB, companyName: r.nomacheteur, siren: sirenOf(out.ids[0]),
  };
}

export const boamp: Collector = {
  kind: "BOAMP",
  async collect(source, since, ctx) {
    const terms = ((source.config as { terms?: string[] }).terms ?? DEFAULT_TERMS).filter(Boolean);
    let rows: BoampRecord[];
    if (ctx.demo) {
      rows = readRadarFixtures<BoampRecord>("boamp", "results");
      const shift = demoShift(rows.map((r) => new Date(r.dateparution)), ctx.now);
      rows = rows.map((r) => ({ ...r, dateparution: shift(new Date(r.dateparution)).toISOString().slice(0, 10) }));
    } else {
      const q = terms.map((t) => `search("${t.replace(/"/g, "")}")`).join(" or ");
      const where = `(${q}) and dateparution >= "${since.toISOString().slice(0, 10)}"`;
      rows = [];
      for (let offset = 0; offset < 500; offset += 100) {
        const page = await getJson<{ results: BoampRecord[] }>(`${BASE}?where=${encodeURIComponent(where)}&order_by=dateparution%20desc&limit=100&offset=${offset}`);
        rows.push(...page.results);
        if (page.results.length < 100) break;
      }
    }
    return rows.filter((r) => new Date(r.dateparution) >= since).map((r) => mapBoamp(r, terms)).filter((e): e is RawEvidence => !!e);
  },
};
