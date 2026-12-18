// Company lookup on the free, keyless API Recherche d'entreprises (recherche-entreprises.api.gouv.fr).
// The fake implementation (fixtures) is used in tests and when COMPANY_LOOKUP=fake.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export type Company = {
  siren: string;
  siret: string | null; // head office
  name: string;
  legalForm: string | null;
  address: string | null;
  city: string | null;
};

// INSEE legal category codes most common for freelancers' companies
const LEGAL_FORMS: Record<string, string> = {
  "1000": "Entreprise individuelle",
  "5499": "SARL",
  "5498": "EURL",
  "5710": "SAS",
  "5720": "SASU",
  "5599": "SA",
};

export const companyLookupMode = () =>
  process.env.COMPANY_LOOKUP === "fake" || process.env.VITEST ? "fake" : "live";

const fixtureDir = () => path.join(process.cwd(), "tests", "fixtures", "companies");

/** Maps one result of the API (or a fixture, same shape) to a Company. */
export function mapCompany(r: {
  siren: string;
  nom_complet?: string;
  nom_raison_sociale?: string;
  nature_juridique?: string;
  siege?: { siret?: string; adresse?: string; libelle_commune?: string };
}): Company {
  return {
    siren: r.siren,
    siret: r.siege?.siret ?? null,
    name: r.nom_raison_sociale || r.nom_complet || r.siren,
    legalForm: r.nature_juridique ? LEGAL_FORMS[r.nature_juridique] ?? r.nature_juridique : null,
    address: r.siege?.adresse ?? null,
    city: r.siege?.libelle_commune ?? null,
  };
}

export async function lookupCompany(q: { siren: string } | { query: string }): Promise<Company[]> {
  const term = "siren" in q ? q.siren.replace(/\s/g, "") : q.query.trim();
  if (!term) return [];
  if (companyLookupMode() === "fake") {
    if (!existsSync(fixtureDir())) return [];
    const all = readdirSync(fixtureDir())
      .filter((f) => f.endsWith(".json"))
      .flatMap((f) => (JSON.parse(readFileSync(path.join(fixtureDir(), f), "utf8")).results ?? []) as Parameters<typeof mapCompany>[0][]);
    const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const t = fold(term);
    return all.filter((r) => r.siren === term || fold(r.nom_complet ?? "").includes(t)).map(mapCompany);
  }
  const url = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(term)}&per_page=5`;
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Annuaire des entreprises indisponible (${res.status}).`);
  const body = (await res.json()) as { results?: Parameters<typeof mapCompany>[0][] };
  return (body.results ?? []).map(mapCompany);
}
