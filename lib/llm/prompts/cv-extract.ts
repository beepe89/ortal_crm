// Prompt and schema for reading a CV or a LinkedIn "Save to PDF" export (spec F4, step 2).
import { z } from "zod";

export const PROMPT_VERSION = "cv-extract@2";

const evidence = z.string().describe("Exact passage copied from the document that supports the value (max 160 characters).");

export const CvExtraction = z.object({
  fullName: z.string().nullable(),
  title: z.object({ value: z.string(), evidence }).nullable(),
  location: z.object({ value: z.string(), evidence }).nullable(),
  summary: z.string().nullable(),
  experiences: z.array(
    z.object({
      title: z.string(),
      client: z.string(),
      startDate: z.string().nullable().describe("YYYY-MM, or null if unknown"),
      endDate: z.string().nullable().describe("YYYY-MM, or null if ongoing or unknown"),
      description: z.string().nullable(),
      evidence,
    }),
  ),
  certifications: z.array(
    z.object({ name: z.string(), issuer: z.string().nullable(), year: z.number().int().nullable(), evidence }),
  ),
  skills: z.array(
    z.object({
      name: z.string(),
      years: z.number().nullable().describe("Years of practice stated or computable from the document, else null"),
      // optional: imports read with cv-extract@1 have no category
      category: z.string().nullable().optional().describe("One of the catalogue categories listed in the instructions that fits the skill, else null"),
      evidence,
    }),
  ),
});
export type CvExtraction = z.infer<typeof CvExtraction>;

export const cvPrompt = (categories: string[]) => `You read the CV or LinkedIn profile export of an SAP consultant and return its content as JSON.

Rules:
- Only report what the document says. Never guess a value; use null or leave a list empty instead.
- Every value comes with "evidence": a short passage copied verbatim from the document (max 160 characters).
- Dates are YYYY-MM. An ongoing position has endDate null.
- Skills: SAP modules, products and methods (e.g. "S/4HANA Finance (FI)", "SAP SD", "SAP Activate", "ABAP"), with the years of practice only when the document states them or the dated experiences make them clear.
- Skill category: pick the one that fits from this list, copied exactly, or null when none fits: ${categories.map((c) => `"${c}"`).join(", ") || "(none)"}.
- Keep the document's language for titles and descriptions.`;

/**
 * Deterministic answer of the fake provider for an unknown document: the first line as the name and
 * the catalogue-looking SAP terms found in the text, with no years. Used only without an API key.
 */
export function fakeCvDefault(input: string): CvExtraction {
  const lines = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const terms = ["S/4HANA", "SAP FI", "SAP CO", "SAP MM", "SAP SD", "SAP PP", "SuccessFactors", "SAP BTP", "Fiori", "ABAP", "SAP Activate"];
  const skills = terms
    .map((t) => ({ t, line: lines.find((l) => l.toLowerCase().includes(t.toLowerCase())) }))
    .filter((x): x is { t: string; line: string } => !!x.line)
    .map(({ t, line }) => ({ name: t, years: null, category: null, evidence: line.slice(0, 160) }));
  return {
    fullName: lines[0]?.slice(0, 80) ?? null,
    title: lines[1] ? { value: lines[1].slice(0, 120), evidence: lines[1].slice(0, 160) } : null,
    location: null,
    summary: null,
    experiences: [],
    certifications: [],
    skills,
  };
}
