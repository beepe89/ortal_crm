// « Interroger le radar » (WO-011 §1): a question in French → a filter object over the radar's tables. The model
// never writes a query; the app runs the filters. Anything outside the radar is refused.
import { z } from "zod";

export const PROMPT_VERSION = "radar-ask@1";
export const PHASES = ["STUDY", "TENDER", "SELECTION", "BUILD", "ROLLOUT", "HYPERCARE", "RUN"] as const;
export const PROJECT_TYPES = ["MIGRATION", "ROLLOUT", "UPGRADE", "RUN_AMS", "CARVE_OUT", "GREENFIELD"] as const;
export const SIZES = ["PME", "ETI", "GE"] as const;
export const REGIONS = ["Île-de-France", "Auvergne-Rhône-Alpes", "Provence-Alpes-Côte d'Azur", "Occitanie", "Nouvelle-Aquitaine", "Hauts-de-France", "Grand Est", "Pays de la Loire", "Bretagne", "Normandie", "Centre-Val de Loire", "Bourgogne-Franche-Comté", "Corse"] as const;

export const RadarQuery = z.object({
  refused: z.boolean().describe("true when the question asks for anything else than companies of the radar and their SAP evidence"),
  refusal: z.string().nullable().describe("Short polite sentence in French when refused"),
  regions: z.array(z.enum(REGIONS)),
  sectors: z.array(z.string()).describe("Sector words in French, e.g. 'agroalimentaire', 'énergie', 'distribution'"),
  sizes: z.array(z.enum(SIZES)),
  products: z.array(z.string()).describe("SAP products: ECC, S/4HANA, SuccessFactors, Ariba, BW, BusinessObjects, BTP…"),
  modules: z.array(z.string()).describe("SAP modules of open roles: FI-CO, MM, SD, PP…"),
  phases: z.array(z.enum(PHASES)),
  projectTypes: z.array(z.enum(PROJECT_TYPES)),
  heatMin: z.number().nullable(),
  heatMax: z.number().nullable(),
  contractEndWithinMonths: z.number().nullable().describe("Public contracts ending within N months from today"),
  contractEndBy: z.string().nullable().describe("Public contracts ending on or before this date, YYYY-MM-DD"),
  hiringWithinDays: z.number().nullable().describe("Companies with an SAP job posting in the last N days"),
  relation: z.enum(["CLIENT", "PROSPECT"]).nullable(),
  watched: z.boolean().describe("Only the accounts the user follows"),
});
export type RadarQuery = z.infer<typeof RadarQuery>;

export const EMPTY_QUERY: RadarQuery = { refused: false, refusal: null, regions: [], sectors: [], sizes: [], products: [], modules: [], phases: [], projectTypes: [], heatMin: null, heatMax: null, contractEndWithinMonths: null, contractEndBy: null, hiringWithinDays: null, relation: null, watched: false };

export const askPrompt = (today: string, sectors: string[]) => `You turn a salesperson's question (in French) about the SAP market radar of Ortal Consulting into filters, as JSON.
Today is ${today}. The radar holds French companies with SAP evidence: installed SAP products, SAP projects (type, phase), public contracts with end dates, SAP job postings, heat 0–100, relation (CLIENT or PROSPECT), size (PME, ETI, GE), region, sector, and whether the user follows the account.
Rules:
- Use only the filters of the schema. Leave a filter empty or null when the question does not mention it.
- "chaud" means heatMin 70. "Grandes entreprises" means GE. "Recrute" without a period means hiringWithinDays 90; "ce mois-ci" means 30.
- "Se terminent en 2027" means contractEndBy "2027-12-31"; "dans les 12 mois" means contractEndWithinMonths 12.
- Known sectors in the radar: ${sectors.join(", ") || "none yet"}.
- If the question asks for anything else (users, passwords, personal data, other tables, actions, code), set refused true with a polite French sentence, and leave every filter empty.`;

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Keyword reading by the fake provider (tests, demo). Covers the ten example questions. */
export function fakeAskDefault(input: string): RadarQuery {
  const q = fold(input);
  const out: RadarQuery = { ...EMPTY_QUERY, regions: [], sectors: [], sizes: [], products: [], modules: [], phases: [], projectTypes: [] };
  if (/mot(s)? de passe|password|utilisateur|e-?mail des|supprime|drop table|salaire/.test(q)) {
    return { ...out, refused: true, refusal: "Je ne peux répondre qu'aux questions sur les entreprises du radar et leurs éléments SAP." };
  }
  for (const r of REGIONS) if (q.includes(fold(r))) out.regions.push(r);
  if (/\bparis\b|francilien/.test(q) && !out.regions.includes("Île-de-France")) out.regions.push("Île-de-France");
  const sectors: [RegExp, string][] = [[/agroalimentaire|alimentaire|boisson|food/, "agroalimentaire"], [/energie|energeticien/, "énergie"], [/distribution|retail|commerce/, "distribution"], [/industrie|industriel/, "industrie"], [/sante|pharma/, "santé"], [/secteur public|collectivite|administration/, "public"]];
  for (const [re, s] of sectors) if (re.test(q)) out.sectors.push(s);
  if (/grand(e)?s? (entreprise|groupe|compte)/.test(q)) out.sizes.push("GE");
  if (/\beti\b/.test(q)) out.sizes.push("ETI");
  if (/\bpme\b/.test(q)) out.sizes.push("PME");
  const products: [RegExp, string][] = [[/\becc\b/, "ECC"], [/s\/?4 ?hana/, "S/4HANA"], [/successfactors/, "SuccessFactors"], [/ariba/, "Ariba"], [/business ?objects|\bbo\b/, "BusinessObjects"], [/\bbtp\b/, "BTP"]];
  const migration = /migr/.test(q);
  for (const [re, p] of products) if (re.test(q) && !(p === "S/4HANA" && migration)) out.products.push(p);
  for (const m of ["FI-CO", "MM", "SD", "PP", "PM", "EWM"]) if (new RegExp(`\\b${fold(m)}\\b`).test(q) && /recrut|profil|consultant/.test(q)) out.modules.push(m);
  if (migration) out.projectTypes.push("MIGRATION");
  if (/appel d.offres|consultation/.test(q)) out.phases.push("TENDER");
  if (/\bchaud/.test(q)) out.heatMin = 70;
  const end = /(?:termin|finiss|echeance)\w*[^.?]*?\ben (20\d\d)/.exec(q);
  if (end) out.contractEndBy = `${end[1]}-12-31`;
  const within = /dans les (\d+) (?:prochains )?mois/.exec(q);
  if (within && /contrat|marche/.test(q)) out.contractEndWithinMonths = Number(within[1]);
  if (/recrut/.test(q)) out.hiringWithinDays = /ce mois/.test(q) ? 30 : 90;
  if (/\bclients?\b/.test(q) && !/client final/.test(q)) out.relation = "CLIENT";
  if (/\bprospects?\b/.test(q)) out.relation = "PROSPECT";
  if (/je suis|suivis|que je suis/.test(q)) out.watched = true;
  return out;
}

/** Suggestions under the question box; the same ten questions are tests (tests/fixtures/radar/ask/questions.json). */
export const EXAMPLE_QUESTIONS = [
  "Quelles entreprises sur ECC dans l'agroalimentaire recrutent des profils SAP en Bretagne ?",
  "Quelles grandes entreprises de la distribution recrutent des profils SAP ?",
  "Quels sont les comptes chauds en Île-de-France ?",
  "Quels prospects préparent une migration vers S/4HANA ?",
  "Quels clients utilisent SuccessFactors ?",
  "Quelles entreprises ont un appel d'offres SAP en cours ?",
  "Grandes entreprises de l'énergie sur le radar",
  "Où en sont les comptes que je suis ?",
  "Quels comptes en migration S/4HANA sont chauds ?",
  "Qui recrute des consultants SAP MM ce mois-ci ?",
];
