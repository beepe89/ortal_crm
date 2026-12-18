// Prompt and schema for reading facts out of one piece of radar evidence (spec F6, "Evidence and account picture" step 2).
// One flat object per fact (type + optional fields): a discriminated union per type compiles into a much larger
// structured-output grammar, which the API refuses past a size (seen with job-enrich@3). Per-type checks are in lib/radar/facts.ts.
import { z } from "zod";
import { productsIn } from "@/lib/radar/products";

export const PROMPT_VERSION = "radar-facts@1";

export const FACT_TYPES = ["SAP_PRODUCT", "PROJECT", "PARTNER", "CONTRACT", "TRIGGER", "HIRING"] as const;
export const PROJECT_TYPES = ["MIGRATION", "ROLLOUT", "UPGRADE", "RUN_AMS", "CARVE_OUT", "GREENFIELD", "OTHER"] as const;
export const PHASES = ["STUDY", "TENDER", "SELECTION", "BUILD", "ROLLOUT", "HYPERCARE", "RUN"] as const;
export const TRIGGERS = ["MERGER", "SALE", "NEW_SITE", "LEADERSHIP_CHANGE", "RESTRUCTURING", "OTHER"] as const;

export const RawFact = z.object({
  type: z.enum(FACT_TYPES),
  quote: z.string().describe("Exact passage copied from the text that supports the fact (max 200 characters)"),
  confidence: z.number().describe("0 to 1"),
  product: z.string().nullable().describe("SAP_PRODUCT: ECC, S/4HANA, BW, SuccessFactors, Ariba, Concur, CCM, TPM, BTP, BusinessObjects…"),
  version: z.string().nullable(),
  projectType: z.enum(PROJECT_TYPES).nullable().describe("PROJECT"),
  phase: z.enum(PHASES).nullable().describe("PROJECT"),
  startDate: z.string().nullable().describe("YYYY-MM or YYYY-MM-DD"),
  endDate: z.string().nullable().describe("YYYY-MM or YYYY-MM-DD"),
  partner: z.string().nullable().describe("PARTNER: integrator or consulting firm"),
  partnerRole: z.string().nullable(),
  amount: z.number().nullable().describe("CONTRACT: amount in euros"),
  durationMonths: z.number().nullable(),
  holder: z.string().nullable().describe("CONTRACT: company holding the contract"),
  trigger: z.enum(TRIGGERS).nullable().describe("TRIGGER"),
  role: z.string().nullable().describe("HIRING: job title"),
  module: z.string().nullable().describe("HIRING: SAP module"),
  contractType: z.string().nullable().describe("HIRING: CDI, CDD, freelance…"),
});
export type RawFact = z.infer<typeof RawFact>;

export const RadarReading = z.object({
  company: z.string().nullable().describe("The company the text is mainly about (the SAP customer or the public buyer), never the publisher, an integrator or a journal"),
  facts: z.array(RawFact),
});
export type RadarReading = z.infer<typeof RadarReading>;

export const RADAR_PROMPT = `You read one piece of public evidence about a French company (a public tender, an award notice, a contract, a legal notice, a press article or a document) and list the facts it states about that company's SAP landscape, as JSON.

Rules:
- Only facts the text states. Never guess. Each fact has "quote": a passage copied verbatim from the text (max 200 characters) that supports it.
- SAP_PRODUCT: an SAP product the company uses or will use (product, version when stated).
- PROJECT: an SAP project (projectType, phase: STUDY, TENDER for a call for tenders, SELECTION, BUILD, ROLLOUT, HYPERCARE, RUN; dates when stated).
- PARTNER: an integrator or consulting firm working on the company's SAP (partner, partnerRole).
- CONTRACT: a public contract (amount, start, durationMonths, end, holder).
- TRIGGER: merger, sale, new site, leadership change, restructuring stated in the text.
- HIRING: an SAP role the company is hiring for (role, module, contractType).
- "company" is the SAP customer or public buyer the text is about, not the newspaper, not the integrator.
- Never extract the names, emails or phone numbers of individuals.
- No facts when the text is not about SAP or ERP software: answer {"company": null, "facts": []}.`;

const MONTHS: Record<string, string> = { janvier: "01", février: "02", mars: "03", avril: "04", mai: "05", juin: "06", juillet: "07", août: "08", septembre: "09", octobre: "10", novembre: "11", décembre: "12" };

/** Sentence of `text` containing the first match of `re`, at most 200 characters (the fake provider's quotes). */
function sentence(text: string, re: RegExp): string | null {
  const m = re.exec(text);
  if (!m) return null;
  const start = Math.max(0, ...[".", "\n"].map((c) => text.lastIndexOf(c, m.index) + 1));
  const ends = [".", "\n"].map((c) => text.indexOf(c, m.index + m[0].length)).filter((i) => i >= 0);
  const end = Math.min(ends.length ? Math.min(...ends) : text.length, start + 200);
  return text.slice(start, end).trim();
}

const empty = { product: null, version: null, projectType: null, phase: null, startDate: null, endDate: null, partner: null, partnerRole: null, amount: null, durationMonths: null, holder: null, trigger: null, role: null, module: null, contractType: null };

/**
 * Keyword reading by the fake provider (no API key, tests, demo). Input: "Titre : …\nSource : …\n\n<text>".
 */
export function fakeRadarDefault(input: string): RadarReading {
  const title = /^Titre : (.*)$/m.exec(input)?.[1] ?? "";
  const text = input.split(/\n\n/).slice(1).join("\n\n");
  const all = `${title}\n${text}`;
  const facts: RawFact[] = [];
  for (const product of productsIn(all)) {
    const re = new RegExp(product.replace(/[/]/g, "\\/?").replace("S\\/?4HANA", "S\\/?4\\s?HANA").replace("BusinessObjects", "Business\\s?Objects?|BO\\b"), "i");
    const q = sentence(text, re) ?? sentence(title, re);
    if (q) facts.push({ ...empty, type: "SAP_PRODUCT", product, quote: q, confidence: 0.8 });
  }
  const proj: [RegExp, (typeof PROJECT_TYPES)[number]][] = [[/migration|bascule/i, "MIGRATION"], [/d[ée]ploi(?:ement|era|e)\b|rollout/i, "ROLLOUT"], [/mont[ée]e de version|upgrade/i, "UPGRADE"], [/tierce maintenance|\bTMA\b|maintenance applicative|\bMCO\b/i, "RUN_AMS"]];
  const p = proj.find(([re]) => re.test(all) && /SAP|S\/4|ERP|progiciel/i.test(all));
  if (p) {
    const q = sentence(text, p[0]) ?? sentence(title, p[0]);
    const phase = /appel d'offres|avis de marché|consultation|Nature : Avis de marché/i.test(all) ? "TENDER" : /choisit|retient|sélectionne/i.test(all) ? "SELECTION" : /go-live|mise en production|a basculé|ont basculé|vient de basculer/i.test(all) ? "HYPERCARE" : p[1] === "RUN_AMS" ? "RUN" : "BUILD";
    const start = /(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\s+(20\d\d)/i.exec(all);
    if (q) facts.push({ ...empty, type: "PROJECT", projectType: p[1], phase, startDate: start ? `${start[2]}-${MONTHS[start[1].toLowerCase()]}` : null, quote: q, confidence: 0.7 });
  }
  const partner = /(?:accompagn[ée]e?s? par|avec l'intégrateur|avec le cabinet|retenu|attribué à|confié à)\s+(\p{Lu}[\p{L}\d'’&-]*(?:\.[\p{L}]+)?(?:[ ]+\p{Lu}[\p{L}\d'’&-]*)?)/u.exec(text);
  if (partner) facts.push({ ...empty, type: "PARTNER", partner: partner[1], partnerRole: "intégrateur", quote: sentence(text, new RegExp(partner[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))!, confidence: 0.7 });
  const trig: [RegExp, (typeof TRIGGERS)[number]][] = [[/fusion|absorption/i, "MERGER"], [/cession|vente du fonds/i, "SALE"], [/nouvelle usine|nouveau site|ouverture d'un site/i, "NEW_SITE"], [/redressement|sauvegarde|liquidation|restructuration/i, "RESTRUCTURING"]];
  const t = trig.find(([re]) => re.test(all));
  if (t) {
    const q = sentence(text, t[0]) ?? sentence(title, t[0]);
    if (q) facts.push({ ...empty, type: "TRIGGER", trigger: t[1], quote: q, confidence: 0.7 });
  }
  const company =
    /^(?:Nature|Acheteur) : /m.test(text) ? /^Acheteur : (.*)$/m.exec(text)?.[1] ?? null
      : /^(.+?)\s+(?:choisit|retient|lance|migre|déploie|bascule|passe à|sélectionne|confie)\b/.exec(title)?.[1] ?? null;
  return { company: facts.length ? company : null, facts };
}
