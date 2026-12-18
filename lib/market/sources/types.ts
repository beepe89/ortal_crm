// Common shape of a job source (spec F5 "Sources").
import type { WatchQuery } from "@prisma/client";

export type RawPosting = {
  source: "france_travail" | "adzuna";
  externalId: string;
  url: string;
  title: string;
  companyRaw: string | null;
  location: string | null;
  contractType: string | null;
  publishedAt: Date | null;
  description: string;
};

export interface JobSource {
  name: RawPosting["source"];
  /** "live" with API keys, "fake" (fixtures) otherwise. */
  mode(): "live" | "fake";
  search(query: Pick<WatchQuery, "keywords" | "location" | "contractTypes">, since: Date, now: Date): Promise<RawPosting[]>;
}
