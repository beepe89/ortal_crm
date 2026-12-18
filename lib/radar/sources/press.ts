// French IT press and SAP newsroom RSS feeds (one RadarSource per feed, ADMIN-editable). Title, link, date and the
// feed's summary are kept; the article page is read only when the source allows it (config.fetchArticle) and robots.txt does.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { mentionsSapSoftware } from "@/lib/radar/terms";
import { allowedByRobots, getText } from "@/lib/radar/http";
import { articleText, parseFeed, type FeedItem } from "@/lib/radar/rss";
import { demoShift } from "@/lib/radar/fixtures";
import { LICENCES, type Collector, type RawEvidence } from "@/lib/radar/types";

export type PressConfig = { url: string; fetchArticle?: boolean };

export const urlHash = (u: string) => createHash("sha256").update(u.trim()).digest("hex").slice(0, 32);

export function mapPressItem(i: FeedItem, feedLabel: string, body?: string): RawEvidence | null {
  const text = [i.title, i.summary, body].filter(Boolean).join("\n\n");
  if (!mentionsSapSoftware(text)) return null;
  return {
    source: "PRESS", externalId: urlHash(i.link), url: i.link, title: i.title.slice(0, 300), publishedAt: i.date ?? new Date(),
    rawText: `${text}\n\nSource : ${feedLabel}`.slice(0, 20_000), licence: `${LICENCES.PRESS} (${feedLabel})`, companyName: null, siren: null,
  };
}

function demoItems(now: Date): FeedItem[] {
  const dir = path.join(process.cwd(), "tests", "fixtures", "radar", "press");
  if (!existsSync(dir)) return [];
  const items = readdirSync(dir).filter((f) => f.endsWith(".xml")).sort().flatMap((f) => parseFeed(readFileSync(path.join(dir, f), "utf8")));
  const shift = demoShift(items.map((i) => i.date ?? now), now);
  return items.map((i) => ({ ...i, date: i.date ? shift(i.date) : null }));
}

export const press: Collector = {
  kind: "PRESS",
  async collect(source, since, ctx) {
    const cfg = source.config as PressConfig & { gdelt?: boolean; query?: string };
    if (cfg.gdelt) {
      // WO-011: GDELT as a press source, deduplicated against the RSS feeds by article URL
      const { collectGdelt } = await import("@/lib/radar/sources/gdelt");
      const { prisma } = await import("@/lib/prisma");
      const feeds = (await prisma.radarSource.findMany({ where: { kind: "PRESS" }, select: { config: true } })).map((s) => (s.config as { url?: string }).url ?? "").filter(Boolean);
      return collectGdelt({ gdelt: true, query: cfg.query, fetchArticle: cfg.fetchArticle }, since, { now: ctx.now, demo: ctx.demo, pressFeeds: feeds });
    }
    const items = ctx.demo ? demoItems(ctx.now) : parseFeed(await getText(cfg.url));
    const out: RawEvidence[] = [];
    for (const i of items) {
      if (i.date && i.date < since) continue;
      let body: string | undefined;
      if (!ctx.demo && cfg.fetchArticle && mentionsSapSoftware(`${i.title} ${i.summary}`) && (await allowedByRobots(i.link))) {
        try {
          body = articleText(await getText(i.link));
        } catch {
          // the summary is enough
        }
      }
      const e = mapPressItem(i, source.label, body);
      if (e) out.push(e);
    }
    return out;
  },
};
