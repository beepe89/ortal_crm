// Fact extraction (WO-008 §4): one call per evidence text, cached by text hash; quotes checked against the text.
import { createHash } from "node:crypto";
import { extract } from "@/lib/llm";
import { RadarReading, RADAR_PROMPT, PROMPT_VERSION, fakeRadarDefault } from "@/lib/llm/prompts/radar-facts";
import { checkFacts, type CheckedFact } from "@/lib/radar/facts";

export const RADAR_PROMPT_VERSION = PROMPT_VERSION;
export const textHash = (t: string) => createHash("sha256").update(t).digest("hex");

export const radarInput = (e: { title: string; source: string; publishedAt: Date; rawText: string }) =>
  `Titre : ${e.title}\nSource : ${e.source}\nDate : ${e.publishedAt.toISOString().slice(0, 10)}\n\n${e.rawText}`;

export async function extractFacts(e: { title: string; source: string; publishedAt: Date; rawText: string }) {
  const r = await extract(RadarReading, radarInput(e), { prompt: RADAR_PROMPT, promptVersion: PROMPT_VERSION, fakeDefault: fakeRadarDefault });
  const { kept, dropped } = checkFacts(r.data.facts, `${e.title}\n${e.rawText}`);
  return { company: r.data.company, facts: kept as CheckedFact[], dropped, model: r.model, tokensIn: r.usage.inputTokens, tokensOut: r.usage.outputTokens };
}
