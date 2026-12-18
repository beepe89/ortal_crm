// Reading one offer (spec F5 step 4, WO-007): the main reading, then — for an intermediary's relevant offer —
// the clues about its client in a second, small call. Shared by the pipeline and the end-client evaluation.
import { extract } from "@/lib/llm";
import { JobReading, JOB_PROMPT, PROMPT_VERSION, fakeJobDefault, type JobEnrichment, type Clues } from "@/lib/llm/prompts/job-enrich";
import { JobClues, CLUES_PROMPT, PROMPT_VERSION as CLUES_VERSION, fakeCluesDefault, toClues } from "@/lib/llm/prompts/job-clues";
import { enrichmentInput } from "@/lib/market/normalize";
import { isIntermediary, posterTypeOf } from "@/lib/market/intermediaries";

export { PROMPT_VERSION as JOB_READING_VERSION } from "@/lib/llm/prompts/job-enrich";

type Raw = { title: string; companyRaw: string | null; location: string | null; contractType: string | null; description: string };
export type ReadResult = { enrichment: JobEnrichment; model: string; calls: number; tokensIn: number; tokensOut: number };

export async function readClues(p: Raw): Promise<{ clues: Clues; tokensIn: number; tokensOut: number }> {
  const r = await extract(JobClues, enrichmentInput(p), { prompt: CLUES_PROMPT, promptVersion: CLUES_VERSION, fakeDefault: fakeCluesDefault });
  return { clues: toClues(r.data), tokensIn: r.usage.inputTokens, tokensOut: r.usage.outputTokens };
}

/** Whether a reading of this offer should carry clues: a relevant offer from an intermediary. */
export const needsClues = (companyRaw: string | null, e: Pick<JobEnrichment, "relevant" | "posterType">) =>
  e.relevant.value === true && isIntermediary(posterTypeOf(companyRaw, e.posterType.value));

export async function readPosting(p: Raw): Promise<ReadResult> {
  const r = await extract(JobReading, enrichmentInput(p), { prompt: JOB_PROMPT, promptVersion: PROMPT_VERSION, fakeDefault: fakeJobDefault });
  const out: ReadResult = { enrichment: r.data, model: r.model, calls: 1, tokensIn: r.usage.inputTokens, tokensOut: r.usage.outputTokens };
  if (needsClues(p.companyRaw, r.data)) {
    const c = await readClues(p);
    out.enrichment = { ...r.data, clues: c.clues };
    out.calls += 1;
    out.tokensIn += c.tokensIn;
    out.tokensOut += c.tokensOut;
  }
  return out;
}
