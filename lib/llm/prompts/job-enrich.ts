// Prompt and schema for reading one job offer (spec F5, pipeline step 4).
import { z } from "zod";
import { levelFromYears } from "@/lib/skill-levels";

export const PROMPT_VERSION = "job-enrich@3";

const evidence = z.string().nullable().describe("Exact passage copied from the offer that supports the value (max 160 characters), or null when the value is null.");
const field = <T extends z.ZodTypeAny>(value: T) => z.object({ value: value.nullable(), evidence });

export const POSTER_TYPES = ["END_CLIENT", "IT_SERVICES", "RECRUITMENT_AGENCY", "PLATFORM", "UMBRELLA", "UNKNOWN"] as const;
export const COMPANY_SIZES = ["TPE", "PME", "ETI", "GE"] as const;
export const PROJECT_TYPES = ["S4_MIGRATION", "ROLLOUT", "UPGRADE", "RUN_AMS", "GREENFIELD", "OTHER"] as const;
export const CONTRACT_TYPES = ["CDI", "CDD", "FREELANCE", "OTHER"] as const;
export const REMOTE = ["NONE", "PARTIAL", "FULL"] as const;

export const JobEnrichment = z.object({
  relevant: z.object({ value: z.boolean().describe("true when the job itself is an SAP role (consulting, project, key user, SAP application owner, SAP developer)"), evidence }),
  posterType: z.object({ value: z.enum(POSTER_TYPES), evidence }),
  endClient: field(z.string()).describe("The client named by an IT services firm or a recruitment agency, else null"),
  contractType: field(z.enum(CONTRACT_TYPES)),
  skills: z.array(
    z.object({
      name: z.string().describe("SAP module or skill, e.g. 'SAP FI-CO', 'SAP SD', 'SAP MM', 'SAP PP', 'SAP SuccessFactors', 'SAP BTP', 'ABAP', 'Gestion de projet SAP'"),
      level: z.number().int().min(1).max(4).describe("Required level inferred from the stated experience: 1 junior (<2 years), 2 confirmed (2–5 years), 3 senior (5–10 years), 4 expert (>10 years); 2 if not stated"),
      evidence: z.string(),
    }),
  ),
  projectType: field(z.enum(PROJECT_TYPES)),
  seniority: field(z.string()).describe("Seniority as stated (junior, confirmé, senior, years of experience)"),
  startDate: field(z.string().describe("YYYY-MM")),
  durationMonths: field(z.number().int()),
  dailyRate: field(z.number()).describe("Daily rate in euros, only if stated"),
  remote: field(z.enum(REMOTE)),
  confidence: z.number().min(0).max(1).describe("Your confidence in the whole reading, 0–1"),
  // WO-007: what the text says about the client behind the offer (optional: readings before job-enrich@3 have none)
  clues: z
    .object({
      sector: z.object({
        value: z.string().nullable().describe("Business sector of the client as stated, e.g. 'cosmétique', 'industrie automobile', 'grande distribution'"),
        nafSection: z.string().nullable().describe("NAF rev.2 section letter A–U matching that sector when clear (C manufacturing, G trade, K finance, D energy, H transport…), else null"),
        evidence,
      }),
      companySize: z.object({ value: z.enum(COMPANY_SIZES).nullable().describe("TPE <10, PME <250, ETI <5000, GE ≥5000 employees, only from the text"), evidence }),
      site: z.object({
        city: z.string().nullable(),
        department: z.string().nullable().describe("French department number, e.g. '69', '92', '2A'"),
        name: z.string().nullable().describe("A named site: 'usine de Saint-Priest', 'siège à La Défense'"),
        evidence,
      }),
      descriptors: z.array(z.object({ value: z.string(), evidence: z.string() })).describe("Up to 5 phrases that identify the client: 'leader européen de la cosmétique', 'acteur majeur du rail'"),
      program: z.object({ value: z.string().nullable().describe("Programme or project name, e.g. 'programme Phoenix'"), evidence }),
      stack: z.array(z.string()).describe("Up to 15 named SAP modules, versions and other tools (Salesforce, Kyriba…)"),
    })
    .optional(),
});
export type JobEnrichment = z.infer<typeof JobEnrichment>;

export const JOB_PROMPT = `You read one job offer published in France and say whether it reveals an SAP need, and its details, as JSON.

Rules:
- Only report what the offer says. Never guess: use null (and evidence null) when the offer does not state a value.
- Every non-null value comes with "evidence": a short passage copied verbatim from the offer (max 160 characters).
- relevant is false when SAP is only a nice-to-have tool for a non-SAP job (e.g. an accountant "who knows SAP").
- posterType: END_CLIENT when the company recruits for itself; IT_SERVICES for an ESN / consulting firm placing people at a client; RECRUITMENT_AGENCY for a recruitment firm; UNKNOWN otherwise.
- posterType: PLATFORM for a freelance marketplace (Malt, Collective.work, Freelance.com…); UMBRELLA for a portage salarial company.
- endClient: only when the offer names the final client.
- clues: what the text says about the client behind the offer (sector, size, site, identifying phrases, programme name, tools). Copy what the text says; never guess or name a company that the text does not name.
- Never extract the names, emails or phone numbers of recruiters or contacts.`;

const MONTHS: Record<string, string> = {
  janvier: "01", février: "02", fevrier: "02", mars: "03", avril: "04", mai: "05", juin: "06",
  juillet: "07", août: "08", aout: "08", septembre: "09", octobre: "10", novembre: "11", décembre: "12", decembre: "12",
};
const SKILL_TERMS: [RegExp, string][] = [
  [/\bFI[- /]?CO\b/i, "SAP FI-CO"],
  [/\b(?:SAP )?FI\b(?![- /]?CO)/, "SAP FI"],
  [/\bSD\b/, "SAP SD"],
  [/\bMM\b/, "SAP MM"],
  [/\bPP\b/, "SAP PP"],
  [/SuccessFactors/i, "SAP SuccessFactors"],
  [/\bBTP\b/, "SAP BTP"],
  [/Fiori/i, "SAP Fiori"],
  [/\bABAP\b/, "ABAP"],
  [/\bCCM\b/, "SAP CCM"],
  [/gestion de projet SAP|chef de projet|pilote[zr]? (?:le|du) (?:programme|rollout|projet)/i, "Gestion de projet SAP"],
];

/** Sentence of `text` around the first match of `re`, shortened to 160 characters. */
function quote(text: string, re: RegExp): string | null {
  const m = re.exec(text);
  if (!m) return null;
  const start = Math.max(text.lastIndexOf(".", m.index) + 1, m.index - 80);
  const endDot = text.indexOf(".", m.index + m[0].length);
  const end = Math.min(endDot === -1 ? text.length : endDot, start + 160);
  return text.slice(start, end).trim();
}
const pick = <T>(text: string, rules: [RegExp, T][]): { value: T | null; evidence: string | null } => {
  for (const [re, value] of rules) {
    const e = quote(text, re);
    if (e) return { value, evidence: e };
  }
  return { value: null, evidence: null };
};

/**
 * Deterministic reading by the fake provider (no API key): keyword rules over the offer text.
 * Input format: "Titre : …\nEntreprise : …\nLieu : …\nContrat : …\n\n<description>".
 */
export function fakeJobDefault(input: string): JobEnrichment {
  const title = /^Titre : (.*)$/m.exec(input)?.[1] ?? "";
  const company = /^Entreprise : (.*)$/m.exec(input)?.[1] ?? "";
  const contract = /^Contrat : (.*)$/m.exec(input)?.[1] ?? "";
  const body = input.split(/\n\n/).slice(1).join("\n\n");
  const text = `${title}. ${body}`;

  const skills = SKILL_TERMS.flatMap(([re, name]) => {
    const e = quote(text, re);
    return e ? [{ name, evidence: e }] : [];
  }).filter((s, i, all) => !(s.name === "SAP FI" && all.some((o) => o.name === "SAP FI-CO")));
  const years = Number(/(\d+)\s*ans d'expérience/.exec(text)?.[1] ?? NaN);
  const level = Number.isNaN(years) ? 2 : levelFromYears(years);
  const sapRole = /\bSAP\b|S\/4HANA/i.test(title) || /(consultant|chef de projet|key user|responsable applicatif|architecte|développeur ABAP)[^.]*\bSAP\b/i.test(text);
  const posterType = pick<JobEnrichment["posterType"]["value"]>(text, [
    [/cabinet de recrutement|recrute pour (?:l'un de )?ses clients/i, "RECRUITMENT_AGENCY"],
    [/\bESN\b|cabinet de conseil|pour le compte de notre client/i, "IT_SERVICES"],
    [/rejoignez|nous recrutons|recrute (?:son|sa|un|une|pour sa)|renforcent leur|au sein de|lance la migration|cherche un/i, "END_CLIENT"],
  ]);
  const client = /(?:pour le compte de notre client|chez notre client)\s+([A-ZÉ][\w'’ -]+?)(?=\s+(?:un|une|pour|sur)\b|[,.])/.exec(text);
  const start = /(janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)\s+(20\d\d)/i.exec(text);
  const duration = /(\d+)\s*mois/.exec(text);
  const rate = /TJM\s*(?:de\s*)?(\d{3,4})/i.exec(text);

  return {
    relevant: { value: sapRole && skills.length > 0, evidence: quote(text, /\bSAP\b|S\/4HANA/i) },
    posterType: posterType.value ? { value: posterType.value, evidence: posterType.evidence } : { value: "UNKNOWN", evidence: null },
    endClient: client ? { value: client[1].trim(), evidence: quote(text, new RegExp(client[1])) } : { value: null, evidence: null },
    contractType: pick<NonNullable<JobEnrichment["contractType"]["value"]>>(`${contract}. ${text}`, [
      [/freelance|indépendant|\bTJM\b|Mission \/ freelance/i, "FREELANCE"],
      [/\bCDD\b|durée déterminée/i, "CDD"],
      [/\bCDI\b|durée indéterminée/i, "CDI"],
    ]),
    skills: skills.map((s) => ({ ...s, level })),
    projectType: pick<NonNullable<JobEnrichment["projectType"]["value"]>>(text, [
      [/migration[^.]*S\/4HANA|S\/4HANA[^.]*migration|déploiement S\/4HANA/i, "S4_MIGRATION"],
      [/rollout|déploiement/i, "ROLLOUT"],
      [/\bTMA\b|\brun\b|\bAMS\b/i, "RUN_AMS"],
      [/montée de version|upgrade/i, "UPGRADE"],
      [/greenfield|nouvelle implémentation/i, "GREENFIELD"],
    ]),
    seniority: pick<string>(text, [
      [/\bsenior(?![a-zà-ÿ])/i, "Senior"],
      [/\bconfirmée?(?![a-zà-ÿ])/i, "Confirmé"],
      [/\bjunior(?![a-zà-ÿ])/i, "Junior"],
      [/\d+\s*ans d'expérience/, `${years} ans`],
    ]),
    startDate: start ? { value: `${start[2]}-${MONTHS[start[1].toLowerCase()]}`, evidence: quote(text, new RegExp(`${start[1]}\\s+${start[2]}`, "i")) } : { value: null, evidence: null },
    durationMonths: duration ? { value: Number(duration[1]), evidence: quote(text, /\d+\s*mois/) } : { value: null, evidence: null },
    dailyRate: rate ? { value: Number(rate[1]), evidence: quote(text, /TJM/i) } : { value: null, evidence: null },
    remote: pick<NonNullable<JobEnrichment["remote"]["value"]>>(text, [
      [/full remote|100 ?% télétravail/i, "FULL"],
      [/télétravail/i, "PARTIAL"],
    ]),
    confidence: company ? 0.7 : 0.5,
    clues: fakeClues(text, skills.map((s) => s.name)),
  };
}

const SECTORS: [RegExp, string, string][] = [
  [/cosm[ée]tique|beaut[ée]/i, "cosmétique", "C"],
  [/pharma|laboratoire|sant[ée]/i, "pharmacie", "C"],
  [/industri|usine|manufactur|a[ée]ronautique|automobile/i, "industrie", "C"],
  [/[ée]nergie|[ée]lectricit|gaz\b/i, "énergie", "D"],
  [/distribution|retail|commerce|enseigne/i, "distribution", "G"],
  [/agro|alimentaire|coop[ée]rative agricole/i, "agroalimentaire", "C"],
  [/banque|assurance|financ/i, "finance", "K"],
  [/transport|logistique|ferroviaire|rail/i, "transport", "H"],
];
const SIZES: [RegExp, (typeof COMPANY_SIZES)[number]][] = [
  [/grand groupe|grand compte|groupe international|leader (?:européen|mondial|français)|\d{2}\s?\d{3} (?:collaborateurs|salariés)/i, "GE"],
  [/\bETI\b|entreprise de taille intermédiaire/i, "ETI"],
  [/\bPME\b/i, "PME"],
];
const CITY_DEPARTMENTS: [RegExp, string, string][] = [
  [/\blyon(?:nais|naise)?\b|villeurbanne|saint-priest/i, "Lyon", "69"], [/\bparis(?:ien|ienne)?\b|la défense/i, "Paris", "75"],
  [/\bmarseille\b|sud-est|provence/i, "Marseille", "13"], [/\btoulouse\b/i, "Toulouse", "31"], [/\bbordeaux\b/i, "Bordeaux", "33"],
  [/\bnantes\b/i, "Nantes", "44"], [/\blille\b/i, "Lille", "59"], [/\breims\b/i, "Reims", "51"], [/\btours\b/i, "Tours", "37"],
];

/** Clues read by keyword rules (fake provider only). */
function fakeClues(text: string, stack: string[]): NonNullable<JobEnrichment["clues"]> {
  const sector = SECTORS.find(([re]) => re.test(text));
  const size = SIZES.find(([re]) => re.test(text));
  const city = CITY_DEPARTMENTS.find(([re]) => re.test(text));
  const descriptors = [...text.matchAll(/(?:leader|acteur (?:majeur|incontournable)|grand groupe|groupe international|enseigne)[^.,;]{3,60}/gi)]
    .slice(0, 5)
    .map((m) => ({ value: m[0].trim(), evidence: quote(text, new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))! }));
  const program = /programme\s+[«"]?([A-Z][\w-]+)/.exec(text);
  return {
    sector: sector ? { value: sector[1], nafSection: sector[2], evidence: quote(text, sector[0]) } : { value: null, nafSection: null, evidence: null },
    companySize: size ? { value: size[1], evidence: quote(text, size[0]) } : { value: null, evidence: null },
    site: city ? { city: city[1], department: city[2], name: null, evidence: quote(text, city[0]) } : { city: null, department: null, name: null, evidence: null },
    descriptors,
    program: program ? { value: `programme ${program[1]}`, evidence: quote(text, /programme\s+/) } : { value: null, evidence: null },
    stack,
  };
}
