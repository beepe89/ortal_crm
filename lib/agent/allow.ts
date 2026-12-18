// Allow-list of read_url (WO-010 §2): official sources, the radar's press domains, the company's own website. Pure.
export const SOURCE_DOMAINS = ["boamp.fr", "ted.europa.eu", "data.economie.gouv.fr", "bodacc.fr", "data.gouv.fr", "annuaire-entreprises.data.gouv.fr", "francetravail.fr", "adzuna.fr"];

export const hostOf = (u: string | null | undefined) => {
  try {
    return u ? new URL(u.startsWith("http") ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase() : null;
  } catch {
    return null;
  }
};

/** Domains a run may read: sources, press feeds of the radar, the company's website. */
export function allowedDomains(pressFeeds: string[], website: string | null): string[] {
  return [...new Set([...SOURCE_DOMAINS, ...pressFeeds.map(hostOf), hostOf(website)].filter((x): x is string => !!x))];
}

export function urlAllowed(url: string, domains: string[]): { ok: true } | { ok: false; reason: string } {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, reason: "Adresse invalide." };
  }
  if (!/^https?:$/.test(u.protocol)) return { ok: false, reason: "Seules les adresses http(s) sont lues." };
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  if (!domains.some((d) => host === d || host.endsWith(`.${d}`))) return { ok: false, reason: `Domaine non autorisé : ${host}. Autorisés : sources officielles, presse du radar, site de l'entreprise.` };
  return { ok: true };
}
