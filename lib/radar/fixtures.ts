// Recorded responses of each radar source (tests/fixtures/radar/<source>/*.json), used with RADAR_DEMO=true and in tests.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export function readRadarFixtures<T>(source: string, key: string): T[] {
  const dir = path.join(process.cwd(), "tests", "fixtures", "radar", source);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => {
      const j = JSON.parse(readFileSync(path.join(dir, f), "utf8"));
      return (key ? j[key] : j) ?? [];
    }) as T[];
}

/** Demo fixtures are dated late 2026: dates move by the same offset so that the newest is the day before the run. */
export function demoShift(dates: Date[], now: Date): (d: Date) => Date {
  const newest = Math.max(...dates.map((d) => d.getTime()));
  const offset = Number.isFinite(newest) ? now.getTime() - 86_400_000 - newest : 0;
  return (d) => (offset > 0 ? new Date(d.getTime() + offset) : d);
}
