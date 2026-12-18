// « Ce qui a changé » on a watched account (WO-009 §4): one short paragraph from the new facts.
import { z } from "zod";

export const PROMPT_VERSION = "radar-changes@1";
export const RadarChanges = z.object({ summary: z.string().describe("2 to 4 sentences in French, factual, no greeting") });
export type RadarChanges = z.infer<typeof RadarChanges>;

export const CHANGES_PROMPT = `You write, in French, a short paragraph (2 to 4 sentences) telling a salesperson what changed on a company they follow, from the new pieces of evidence and facts given as JSON.
Rules: only what the facts say; name the source type (appel d'offres, article, offre d'emploi, BODACC…) and the date; no greeting, no advice, no names of individuals.`;

export type ChangesInput = { company: string; items: { source: string; date: string; title: string; facts: string[] }[] };

/** Fake provider: one sentence per new evidence. */
export function fakeChangesDefault(input: string): RadarChanges {
  const i = JSON.parse(input) as ChangesInput;
  const parts = i.items.slice(0, 4).map((x) => `${x.source} du ${x.date} : ${x.title}${x.facts.length ? ` (${x.facts.slice(0, 2).join(" ; ")})` : ""}.`);
  return { summary: `${i.items.length} nouvel${i.items.length > 1 ? "s" : ""} élément${i.items.length > 1 ? "s" : ""} sur ${i.company}. ${parts.join(" ")}` };
}
