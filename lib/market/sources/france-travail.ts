// France Travail — API "Offres d'emploi" v2 (francetravail.io): OAuth2 client credentials, then
// GET /partenaire/offresdemploi/v2/offres/search. The response mapping is isolated in mapFranceTravail.
import type { JobSource, RawPosting } from "./types";
import { matchesKeywords, readFixtures, shiftDates } from "./fixtures";

const TOKEN_URL = "https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire";
const SEARCH_URL = "https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search";

export type FranceTravailOffer = {
  id: string;
  intitule: string;
  description?: string;
  dateCreation?: string;
  lieuTravail?: { libelle?: string };
  entreprise?: { nom?: string };
  typeContrat?: string;
  typeContratLibelle?: string;
  origineOffre?: { urlOrigine?: string };
};

export function mapFranceTravail(o: FranceTravailOffer): RawPosting {
  return {
    source: "france_travail",
    externalId: o.id,
    url: o.origineOffre?.urlOrigine || `https://candidat.francetravail.fr/offres/recherche/detail/${o.id}`,
    title: o.intitule,
    companyRaw: o.entreprise?.nom?.trim() || null,
    location: o.lieuTravail?.libelle?.replace(/^\d+\s*-\s*/, "") || null,
    contractType: o.typeContratLibelle || o.typeContrat || null,
    publishedAt: o.dateCreation ? new Date(o.dateCreation) : null,
    description: o.description ?? "",
  };
}

const keys = () => ({ id: process.env.FRANCE_TRAVAIL_CLIENT_ID, secret: process.env.FRANCE_TRAVAIL_CLIENT_SECRET });

async function token(): Promise<string> {
  const { id, secret } = keys();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id!, client_secret: secret!, scope: "api_offresdemploiv2 o2dsoffre" }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`France Travail : authentification refusée (${res.status}).`);
  return ((await res.json()) as { access_token: string }).access_token;
}

export const franceTravail: JobSource = {
  name: "france_travail",
  mode: () => (keys().id && keys().secret && !process.env.VITEST ? "live" : "fake"),
  async search(query, since, now) {
    if (this.mode() === "fake") {
      const offers = readFixtures<FranceTravailOffer>("france_travail", "resultats");
      const shift = shiftDates(offers, (o) => (o.dateCreation ? new Date(o.dateCreation) : null), now);
      return offers
        .filter((o) => matchesKeywords(`${o.intitule} ${o.description ?? ""}`, query.keywords))
        .map(mapFranceTravail)
        .map((p) => ({ ...p, publishedAt: shift(p.publishedAt) }));
    }
    const params = new URLSearchParams({
      motsCles: query.keywords,
      minCreationDate: since.toISOString().replace(/\.\d{3}Z$/, "Z"),
      maxCreationDate: now.toISOString().replace(/\.\d{3}Z$/, "Z"),
      range: "0-149",
    });
    const res = await fetch(`${SEARCH_URL}?${params}`, {
      headers: { Authorization: `Bearer ${await token()}`, Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 204) return [];
    if (!res.ok) throw new Error(`France Travail : recherche en échec (${res.status}).`);
    const body = (await res.json()) as { resultats?: FranceTravailOffer[] };
    return (body.resultats ?? []).map(mapFranceTravail);
  },
};
