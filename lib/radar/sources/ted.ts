// TED (EU Publications Office) — above-threshold notices by French buyers. POST /v3/notices/search, anonymous for
// published notices (docs.ted.europa.eu/api/latest/search.html). Checked live on 2026-12-18.
import { DEFAULT_TERMS, relevantText, sirenOf } from "@/lib/radar/terms";
import { getJson } from "@/lib/radar/http";
import { demoShift, readRadarFixtures } from "@/lib/radar/fixtures";
import { LICENCES, type Collector, type RawEvidence } from "@/lib/radar/types";

const URL_SEARCH = "https://api.ted.europa.eu/v3/notices/search";
const FIELDS = ["publication-number", "notice-title", "buyer-name", "buyer-identifier", "publication-date", "notice-type", "description-lot", "description-glo"];

type Multi = Record<string, string | string[]> | null | undefined;
export type TedNotice = {
  "publication-number": string; "notice-title"?: Multi; "buyer-name"?: Multi; "buyer-identifier"?: string[] | string | null;
  "publication-date": string; "notice-type"?: string; "description-lot"?: Multi; "description-glo"?: Multi;
};

const fra = (m: Multi): string[] => {
  if (!m) return [];
  const v = m.fra ?? m.FRA ?? Object.values(m)[0];
  return (Array.isArray(v) ? v : v ? [v] : []).map(String);
};

export function mapTed(n: TedNotice, extraTerms: string[] = []): RawEvidence | null {
  const title = fra(n["notice-title"])[0] ?? `Avis TED ${n["publication-number"]}`;
  const buyer = fra(n["buyer-name"])[0] ?? null;
  const ids = Array.isArray(n["buyer-identifier"]) ? n["buyer-identifier"] : n["buyer-identifier"] ? [n["buyer-identifier"]] : [];
  const rawText = [title, buyer && `Acheteur : ${buyer}`, n["notice-type"] && `Type d'avis : ${n["notice-type"]}`, ...fra(n["description-glo"]), ...fra(n["description-lot"])].filter(Boolean).join("\n");
  if (!relevantText(rawText, extraTerms)) return null;
  return {
    source: "TED", externalId: n["publication-number"], url: `https://ted.europa.eu/fr/notice/-/detail/${n["publication-number"]}`,
    title: title.replace(/^[^–-]+–\s*/, "").slice(0, 300), publishedAt: new Date(n["publication-date"].slice(0, 10) + "T00:00:00Z"),
    rawText: rawText.slice(0, 20_000), licence: LICENCES.TED, companyName: buyer, siren: ids.map(sirenOf).find(Boolean) ?? null,
  };
}

export const ted: Collector = {
  kind: "TED",
  async collect(source, since, ctx) {
    const terms = ((source.config as { terms?: string[] }).terms ?? DEFAULT_TERMS).filter((t) => t.length > 2 || t === "SAP");
    let notices: TedNotice[];
    if (ctx.demo) {
      notices = readRadarFixtures<TedNotice>("ted", "notices");
      const shift = demoShift(notices.map((n) => new Date(n["publication-date"].slice(0, 10))), ctx.now);
      notices = notices.map((n) => ({ ...n, "publication-date": shift(new Date(n["publication-date"].slice(0, 10))).toISOString().slice(0, 10) }));
    } else {
      const ft = terms.map((t) => `FT~"${t.replace(/"/g, "")}"`).join(" OR ");
      const query = `buyer-country=FRA AND (${ft}) AND publication-date>=${since.toISOString().slice(0, 10).replace(/-/g, "")}`;
      notices = [];
      for (let page = 1; page <= 5; page++) {
        const r = await getJson<{ notices: TedNotice[] }>(URL_SEARCH, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query, fields: FIELDS, limit: 100, page }) });
        notices.push(...r.notices);
        if (r.notices.length < 100) break;
      }
    }
    return notices.filter((n) => new Date(n["publication-date"].slice(0, 10)) >= since).map((n) => mapTed(n, terms)).filter((e): e is RawEvidence => !!e);
  },
};
