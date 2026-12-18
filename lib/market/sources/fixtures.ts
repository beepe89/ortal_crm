// Fake sources read tests/fixtures/jobs/<source>/*.json (same shape as the API answers).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export function readFixtures<T>(source: string, key: string): T[] {
  const dir = path.join(process.cwd(), "tests", "fixtures", "jobs", source);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => (JSON.parse(readFileSync(path.join(dir, f), "utf8"))[key] ?? []) as T[]);
}

/**
 * Fixtures are dated December 2026; to keep the demo fresh, fake sources move every date by the same
 * offset so that the newest fixture is one day before the run (gaps between offers are kept).
 */
export function shiftDates<T>(items: T[], get: (t: T) => Date | null, now: Date): (d: Date | null) => Date | null {
  const newest = Math.max(...items.map((i) => get(i)?.getTime() ?? 0));
  if (!Number.isFinite(newest) || newest <= 0) return (d) => d;
  const offset = now.getTime() - 86_400_000 - newest;
  return (d) => (d ? new Date(d.getTime() + (offset > 0 ? offset : 0)) : null);
}

/** Loose keyword match used by the fakes (any keyword word present in title or description). */
export function matchesKeywords(text: string, keywords: string): boolean {
  const t = text.toLowerCase();
  return keywords
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((w) => w.length > 1)
    .some((w) => t.includes(w));
}
