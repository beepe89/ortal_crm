// Pure helpers of the market-watch pipeline (pre-filter, de-duplication keys, company names).
import { createHash } from "node:crypto";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const LEGAL = /\b(sa|sas|sasu|sarl|eurl|sca|snc|se|gmbh|ltd|inc)\b/g;

/** Aggregation key of a company: accents, case, legal forms and punctuation removed. */
export const companyKey = (name: string) => fold(name).replace(/[’'`.,&()-]/g, " ").replace(LEGAL, " ").replace(/\s+/g, " ").trim();

/** Display name: prefer a mixed-case spelling ("Groupe Vernay") over an upper-case one ("GROUPE VERNAY"). */
export function displayName(names: string[]): string {
  const mixed = names.find((n) => n !== n.toUpperCase());
  if (mixed) return mixed.trim();
  const n = (names[0] ?? "").trim().toLowerCase();
  const small = new Set(["de", "du", "des", "la", "le", "les", "et", "d", "l"]);
  return n
    .split(/(\s+|['’-])/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.replace(/^\p{L}/u, (c) => c.toUpperCase())))
    .join("");
}

/** Pre-filter without AI: "SAP" as a word in the title or the description ("sapeur" does not count). */
export const mentionsSap = (title: string, description: string) => /(^|[^\p{L}])SAP([^\p{L}]|$)/iu.test(`${title} ${description}`) || /S\/4\s?HANA/i.test(`${title} ${description}`);

/** Same company, title and city ⇒ the same offer (spec F5 step 3). */
export const duplicateKey = (p: { companyRaw: string | null; title: string; location: string | null }) =>
  [companyKey(p.companyRaw ?? ""), fold(p.title).replace(/\(h\/f\)|h\/f|- cdi|[^a-z0-9/]+/g, " ").replace(/\s+/g, " ").trim(), fold((p.location ?? "").split(/[,(]/)[0]).replace(/\b\d+\b|[^a-z]+/g, " ").trim()].join("|");

export const contentHash = (p: { title: string; companyRaw: string | null; description: string }) =>
  createHash("sha256").update(`${p.title}\n${p.companyRaw ?? ""}\n${p.description}`).digest("hex");

/** Text given to the model for one offer (the fake provider parses the same format). */
export const enrichmentInput = (p: { title: string; companyRaw: string | null; location: string | null; contractType: string | null; description: string }) =>
  `Titre : ${p.title}\nEntreprise : ${p.companyRaw ?? "non précisée"}\nLieu : ${p.location ?? "non précisé"}\nContrat : ${p.contractType ?? "non précisé"}\n\n${p.description}`;
