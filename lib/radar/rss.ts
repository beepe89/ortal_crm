// Minimal RSS 2.0 / Atom reader (title, link, date, summary), no dependency. Pure, tested.
export type FeedItem = { title: string; link: string; date: Date | null; summary: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", laquo: "«", raquo: "»", hellip: "…", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", icirc: "î", ugrave: "ù" };

export function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

export const stripHtml = (s: string) =>
  decodeEntities(decodeEntities(s).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

const tag = (block: string, name: string): string | null => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? m[1] : null;
};

export function parseFeed(xml: string): FeedItem[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  return blocks.map((b) => {
    const atomLink = /<link[^>]*href="([^"]+)"/i.exec(b)?.[1];
    const link = stripHtml(tag(b, "link") ?? "") || atomLink || stripHtml(tag(b, "guid") ?? "");
    const date = tag(b, "pubDate") ?? tag(b, "dc:date") ?? tag(b, "published") ?? tag(b, "updated");
    const d = date ? new Date(stripHtml(date)) : null;
    return {
      title: stripHtml(tag(b, "title") ?? ""),
      link: link.trim(),
      date: d && !Number.isNaN(d.getTime()) ? d : null,
      summary: stripHtml(tag(b, "description") ?? tag(b, "summary") ?? tag(b, "content:encoded") ?? tag(b, "content") ?? "").slice(0, 4000),
    };
  }).filter((i) => i.title && i.link);
}

/** Main text of an article page: <article> when present, else the paragraphs. */
export function articleText(html: string): string {
  const article = /<article[\s>][\s\S]*?<\/article>/i.exec(html)?.[0] ?? html;
  const paras = article.match(/<p[\s>][\s\S]*?<\/p>/gi) ?? [];
  return stripHtml(paras.join("\n")).slice(0, 15_000);
}
