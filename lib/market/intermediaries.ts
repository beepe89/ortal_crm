// Known intermediaries and junk company names (WO-007 §1). The list overrides the model's reading:
// an offer from one of these is never an end client, and they are never proposed as one.
import type { PosterType } from "@prisma/client";

export const INTERMEDIARY_TYPES: PosterType[] = ["IT_SERVICES", "RECRUITMENT_AGENCY", "PLATFORM", "UMBRELLA"];
export const isIntermediary = (t: PosterType | null | undefined) => !!t && INTERMEDIARY_TYPES.includes(t);

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Edit freely: name pattern (folded, lower case) → type. Word boundaries avoid matching inside other names.
const KNOWN: [RegExp, PosterType][] = [
  // freelance platforms
  [/\bcollective\.?work\b/, "PLATFORM"], [/\bfreelance\.com\b/, "PLATFORM"], [/\bmalt\b/, "PLATFORM"], [/\bfree-?work\b/, "PLATFORM"],
  [/\bcreme de la creme\b/, "PLATFORM"], [/\bcomet\b/, "PLATFORM"], [/\bmon consultant independant\b/, "PLATFORM"], [/\bkicklox\b/, "PLATFORM"],
  [/\bfreelance-?republik\b/, "PLATFORM"], [/\bcodeur\.com\b/, "PLATFORM"],
  // umbrella companies (portage salarial)
  [/\bportage\b/, "UMBRELLA"], [/\bumalis\b/, "UMBRELLA"], [/\bitg\b/, "UMBRELLA"],
  // recruitment and staffing agencies
  [/\bmichael page\b/, "RECRUITMENT_AGENCY"], [/\bpage personnel\b/, "RECRUITMENT_AGENCY"], [/\bhays\b/, "RECRUITMENT_AGENCY"], [/\brobert half\b/, "RECRUITMENT_AGENCY"],
  [/\bexpectra\b/, "RECRUITMENT_AGENCY"], [/\badecco\b/, "RECRUITMENT_AGENCY"], [/\brandstad\b/, "RECRUITMENT_AGENCY"], [/\bmanpower\b/, "RECRUITMENT_AGENCY"],
  [/\bspring france\b/, "RECRUITMENT_AGENCY"], [/\bwalters people\b/, "RECRUITMENT_AGENCY"], [/\brobert walters\b/, "RECRUITMENT_AGENCY"], [/\bkorn ferry\b/, "RECRUITMENT_AGENCY"],
  [/\bcabinet de recrutement\b/, "RECRUITMENT_AGENCY"], [/\brecrutement\b/, "RECRUITMENT_AGENCY"],
  // IT services and consulting firms
  [/\bcapgemini\b/, "IT_SERVICES"], [/\bsopra steria\b/, "IT_SERVICES"], [/\baccenture\b/, "IT_SERVICES"], [/\bcgi\b/, "IT_SERVICES"], [/\batos\b/, "IT_SERVICES"],
  [/\binetum\b/, "IT_SERVICES"], [/\balten\b/, "IT_SERVICES"], [/\bakkodis\b/, "IT_SERVICES"], [/\baltran\b/, "IT_SERVICES"], [/\bdevoteam\b/, "IT_SERVICES"],
  [/\bwavestone\b/, "IT_SERVICES"], [/\bdeloitte\b/, "IT_SERVICES"], [/\bkpmg\b/, "IT_SERVICES"], [/\bpwc\b/, "IT_SERVICES"], [/\bernst & young\b/, "IT_SERVICES"],
  [/\bibm\b/, "IT_SERVICES"], [/\bdelaware\b/, "IT_SERVICES"], [/\bseidor\b/, "IT_SERVICES"], [/\bitelligence\b/, "IT_SERVICES"], [/\bntt ?data\b/, "IT_SERVICES"],
  [/\bamaris\b/, "IT_SERVICES"], [/\bexpleo\b/, "IT_SERVICES"], [/\baubay\b/, "IT_SERVICES"], [/\bsii\b/, "IT_SERVICES"], [/\bkeyrus\b/, "IT_SERVICES"],
  [/\bmicropole\b/, "IT_SERVICES"], [/\bonepoint\b/, "IT_SERVICES"], [/\btalan\b/, "IT_SERVICES"], [/\bconseil\b(?! (?:departemental|regional|general|national|constitutionnel|d.etat))/, "IT_SERVICES"], [/\bconsulting\b/, "IT_SERVICES"],
  [/\besn\b/, "IT_SERVICES"],
];

/** Type of a known intermediary from its name, or null. */
export function knownIntermediary(name: string | null | undefined): PosterType | null {
  if (!name) return null;
  const f = fold(name);
  return KNOWN.find(([re]) => re.test(f))?.[1] ?? null;
}

// a company name that is a contract type, a common word or a placeholder (« Stage » in a real Adzuna run)
const JUNK = new Set([
  "stage", "stagiaire", "alternance", "apprentissage", "cdi", "cdd", "interim", "freelance", "independant", "mission", "emploi", "job", "offre",
  "confidentiel", "confidential", "entreprise", "societe", "client", "notre client", "un client", "grand compte", "groupe", "non precise", "non precisee",
  "n/a", "na", "nc", "anonyme", "recrutement", "france", "sap",
]);

export function isJunkCompany(name: string | null | undefined): boolean {
  if (!name) return true;
  const f = fold(name).replace(/[^a-z0-9/ ]+/g, " ").replace(/\s+/g, " ").trim();
  return f.length < 2 || JUNK.has(f);
}

/** Poster type after the known list: the list wins over the model's reading. */
export function posterTypeOf(companyRaw: string | null, model: PosterType): PosterType {
  return knownIntermediary(companyRaw) ?? model;
}
