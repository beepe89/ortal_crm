// GDELT DOC 2.0 (api.gdeltproject.org/api/v2/doc/doc, mode ArtList, no key): wider news coverage, French sources.
// Live check on 2026-12-18: the API answers JSON but throttles anonymous callers (« one every 5 seconds »), so one
// request per run. Results become PRESS evidence keyed by the article URL, so an article already read through an RSS
// feed is not stored twice. Article pages are read under the same rules as read_url (allow-list and robots.txt).
import { mentionsSapSoftware } from "@/lib/radar/terms";
import { RADAR_UA, allowedByRobots, getText } from "@/lib/radar/http";
import { articleText } from "@/lib/radar/rss";
import { demoShift, readRadarFixtures } from "@/lib/radar/fixtures";
import { urlHash } from "@/lib/radar/sources/press";
import { allowedDomains, urlAllowed } from "@/lib/agent/allow";
import { LICENCES, type RawEvidence } from "@/lib/radar/types";

export type GdeltArticle = { url: string; title: string; seendate: string; domain?: string; language?: string; sourcecountry?: string };
export type GdeltConfig = { gdelt: true; query?: string; fetchArticle?: boolean };

// GDELT refuses a quoted phrase as short as "SAP" (« The specified phrase is too short », checked live)
export const DEFAULT_GDELT_QUERY = '(S4HANA OR "SAP ECC" OR "SAP S/4HANA" OR SuccessFactors OR "ERP SAP") sourcecountry:FR';

/** "20261216T083000Z" → Date. */
export const gdeltDate = (s: string) => new Date(s.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"));

export function mapGdelt(a: GdeltArticle, body?: string): RawEvidence | null {
  const text = [a.title, body].filter(Boolean).join("\n\n");
  if (!mentionsSapSoftware(text)) return null;
  return {
    source: "PRESS", externalId: urlHash(a.url), url: a.url, title: a.title.slice(0, 300), publishedAt: gdeltDate(a.seendate),
    rawText: `${text}\n\nSource : ${a.domain ?? new URL(a.url).hostname} (via GDELT)`.slice(0, 20_000),
    licence: `Article de presse référencé par GDELT (${a.domain ?? new URL(a.url).hostname}) — titre et lien`, companyName: null, siren: null,
  };
}

export async function collectGdelt(cfg: GdeltConfig, since: Date, ctx: { now: Date; demo: boolean; pressFeeds: string[] }): Promise<RawEvidence[]> {
  let articles: GdeltArticle[];
  if (ctx.demo) {
    articles = readRadarFixtures<GdeltArticle>("gdelt", "articles");
    const shift = demoShift(articles.map((a) => gdeltDate(a.seendate)), ctx.now);
    articles = articles.map((a) => ({ ...a, seendate: shift(gdeltDate(a.seendate)).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "") }));
  } else {
    const days = Math.min(90, Math.max(1, Math.ceil((ctx.now.getTime() - since.getTime()) / 86_400_000)));
    const params = new URLSearchParams({ query: cfg.query || DEFAULT_GDELT_QUERY, mode: "ArtList", format: "json", maxrecords: "100", sort: "DateDesc", timespan: `${days}d` });
    const res = await fetch(`https://api.gdeltproject.org/api/v2/doc/doc?${params}`, { headers: { "User-Agent": RADAR_UA }, signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    if (!text.trim().startsWith("{")) throw new Error(/limit requests/i.test(text) ? "GDELT : limite de requêtes atteinte (une toutes les 5 secondes), nouvel essai au prochain passage." : /too short/i.test(text) ? "GDELT : un terme de la requête est trop court (mettre au moins 4 lettres entre guillemets)." : `GDELT : réponse inattendue (${text.slice(0, 80)})`);
    articles = (JSON.parse(text) as { articles?: GdeltArticle[] }).articles ?? [];
  }
  const domains = allowedDomains(ctx.pressFeeds, null);
  const out: RawEvidence[] = [];
  for (const a of articles) {
    if (gdeltDate(a.seendate) < since) continue;
    let body: string | undefined;
    if (!ctx.demo && cfg.fetchArticle && urlAllowed(a.url, domains).ok && (await allowedByRobots(a.url))) {
      try {
        body = articleText(await getText(a.url));
      } catch {
        // the title is enough
      }
    }
    const e = mapGdelt(a, body);
    if (e) out.push(e);
  }
  return out;
}
