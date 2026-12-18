// Adzuna — GET /v1/api/jobs/fr/search/{page} with app_id and app_key (developer.adzuna.com).
// The response mapping is isolated in mapAdzuna.
import type { JobSource, RawPosting } from "./types";
import { matchesKeywords, readFixtures, shiftDates } from "./fixtures";

export type AdzunaJob = {
  id: string;
  title: string;
  description?: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  contract_type?: string;
  contract_time?: string;
  redirect_url?: string;
};

const CONTRACT: Record<string, string> = { permanent: "CDI", contract: "Mission / freelance" };

export function mapAdzuna(j: AdzunaJob): RawPosting {
  return {
    source: "adzuna",
    externalId: String(j.id),
    url: j.redirect_url || `https://www.adzuna.fr/details/${j.id}`,
    title: j.title.replace(/<\/?strong>/g, ""),
    companyRaw: j.company?.display_name?.trim() || null,
    location: j.location?.display_name?.split(",")[0]?.trim() || null,
    contractType: j.contract_type ? CONTRACT[j.contract_type] ?? j.contract_type : null,
    publishedAt: j.created ? new Date(j.created) : null,
    description: (j.description ?? "").replace(/<\/?strong>/g, ""),
  };
}

const keys = () => ({ id: process.env.ADZUNA_APP_ID, key: process.env.ADZUNA_APP_KEY });

export const adzuna: JobSource = {
  name: "adzuna",
  mode: () => (keys().id && keys().key && !process.env.VITEST ? "live" : "fake"),
  async search(query, since, now) {
    if (this.mode() === "fake") {
      const jobs = readFixtures<AdzunaJob>("adzuna", "results");
      const shift = shiftDates(jobs, (j) => (j.created ? new Date(j.created) : null), now);
      return jobs
        .filter((j) => matchesKeywords(`${j.title} ${j.description ?? ""}`, query.keywords))
        .map(mapAdzuna)
        .map((p) => ({ ...p, publishedAt: shift(p.publishedAt) }));
    }
    const days = Math.max(1, Math.ceil((now.getTime() - since.getTime()) / 86_400_000));
    const params = new URLSearchParams({
      app_id: keys().id!,
      app_key: keys().key!,
      what: query.keywords,
      max_days_old: String(days),
      results_per_page: "50",
      "content-type": "application/json",
    });
    if (query.location) params.set("where", query.location);
    const res = await fetch(`https://api.adzuna.com/v1/api/jobs/fr/search/1?${params}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Adzuna : recherche en échec (${res.status}).`);
    const body = (await res.json()) as { results?: AdzunaJob[] };
    return (body.results ?? []).map(mapAdzuna);
  },
};

