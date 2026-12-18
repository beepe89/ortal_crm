import { adzuna } from "./adzuna";
import { franceTravail } from "./france-travail";
import type { JobSource } from "./types";

export const ALL_SOURCES: JobSource[] = [franceTravail, adzuna];
export const SOURCE_LABELS: Record<string, string> = { france_travail: "France Travail", adzuna: "Adzuna" };

/** Sources named in MARKET_SOURCES (comma-separated; default: adzuna). */
export function selectedSources(): JobSource[] {
  const names = (process.env.MARKET_SOURCES ?? "adzuna").split(",").map((s) => s.trim()).filter(Boolean);
  return ALL_SOURCES.filter((s) => names.includes(s.name));
}

/** Demo fixtures are read only when MARKET_DEMO=true (test stacks, demos) — never by default in production. */
export const marketDemo = () => process.env.MARKET_DEMO === "true";

/** Sources the market watch queries: selected, and live (API keys set) unless demo mode is on. */
export function activeSources(): JobSource[] {
  return selectedSources().filter((s) => s.mode() === "live" || marketDemo());
}

export type { JobSource, RawPosting } from "./types";
