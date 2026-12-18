// Clues about the client behind an intermediary's offer (WO-007). A second, small call made only for the
// offers of intermediaries: one flat schema keeps the structured-output grammar small.
import { z } from "zod";
import { COMPANY_SIZES, fakeClues, type Clues } from "@/lib/llm/prompts/job-enrich";

export const PROMPT_VERSION = "job-clues@1";

const quote = z.string().nullable().describe("Exact passage of the offer supporting the value (max 160 characters), or null");

export const JobClues = z.object({
  sector: z.string().nullable().describe("Business sector of the client as stated, e.g. 'cosmétique', 'industrie automobile'"),
  nafSection: z.string().nullable().describe("NAF rev.2 section letter A–U for that sector when clear (C manufacturing, G trade, K finance, D energy, H transport), else null"),
  sectorEvidence: quote,
  companySize: z.enum(COMPANY_SIZES).nullable().describe("TPE <10, PME <250, ETI <5000, GE ≥5000 employees, only from the text"),
  sizeEvidence: quote,
  city: z.string().nullable(),
  department: z.string().nullable().describe("French department number, e.g. '69', '92', '2A'"),
  siteName: z.string().nullable().describe("A named site, e.g. 'usine de Saint-Priest', 'siège à La Défense'"),
  siteEvidence: quote,
  descriptors: z.array(z.string()).describe("Up to 5 phrases copied from the offer that identify the client, e.g. 'leader européen de la cosmétique'"),
  program: z.string().nullable().describe("Programme or project name, e.g. 'programme Phoenix'"),
  programEvidence: quote,
  stack: z.array(z.string()).describe("Up to 15 named SAP modules, versions and other tools"),
});
export type JobClues = z.infer<typeof JobClues>;

export const CLUES_PROMPT = `You read one job offer posted in France by an intermediary (IT services firm, freelance platform, umbrella company or recruitment agency) and list, as JSON, what the text says about the client company behind it.

Rules:
- Copy what the text says. Never guess, and never name a company that the text does not name.
- Use null when the offer does not state a value; each value with an "…Evidence" field gets a short passage copied verbatim from the offer.
- descriptors are phrases copied verbatim from the offer (at most 5).
- Read plain wording: « industriel » gives the sector « industrie » (NAF C); « grand groupe », « grand compte » or « leader européen » gives size GE; a city gives its department number (Lyon → 69).
- The intermediary itself is not the client: ignore what the offer says about the intermediary.
- Never extract the names, emails or phone numbers of recruiters or contacts.`;

/** Stored shape (nested, with evidence) from the model's flat answer. */
export function toClues(c: JobClues): Clues {
  return {
    sector: { value: c.sector, nafSection: c.nafSection?.trim().toUpperCase().slice(0, 1) || null, evidence: c.sectorEvidence },
    companySize: { value: c.companySize, evidence: c.sizeEvidence },
    site: { city: c.city, department: c.department, name: c.siteName, evidence: c.siteEvidence },
    descriptors: c.descriptors.slice(0, 5).map((d) => ({ value: d, evidence: d })),
    program: { value: c.program, evidence: c.programEvidence },
    stack: c.stack.slice(0, 15),
  };
}

/** Keyword reading by the fake provider (no API key); same input format as job-enrich. */
export function fakeCluesDefault(input: string): JobClues {
  const title = /^Titre : (.*)$/m.exec(input)?.[1] ?? "";
  const body = input.split(/\n\n/).slice(1).join("\n\n");
  const c = fakeClues(`${title}. ${body}`, []);
  return {
    sector: c.sector.value, nafSection: c.sector.nafSection, sectorEvidence: c.sector.evidence,
    companySize: c.companySize.value, sizeEvidence: c.companySize.evidence,
    city: c.site.city, department: c.site.department, siteName: c.site.name, siteEvidence: c.site.evidence,
    descriptors: c.descriptors.map((d) => d.value), program: c.program.value, programEvidence: c.program.evidence, stack: c.stack,
  };
}
