// Provider-neutral LLM adapter (spec "Cross-cutting building blocks", D6).
// One entry point, `extract()`: text in, schema-validated JSON out, with the model and token usage.
// Provider "anthropic" uses the official SDK with structured outputs; provider "fake" answers from
// fixtures and is used automatically when ANTHROPIC_API_KEY is missing (and always in tests).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ZodType } from "zod";

export type LlmUsage = { inputTokens: number; outputTokens: number };
export type LlmResult<T> = { data: T; model: string; usage: LlmUsage; provider: "anthropic" | "fake" };
export type ExtractOptions<T> = {
  prompt: string;
  promptVersion: string;
  /** Deterministic answer used by the fake provider when no fixture matches the input. */
  fakeDefault?: (input: string) => T;
};

export class LlmError extends Error {}

export const llmModel = () => process.env.LLM_MODEL || "claude-haiku-5-5";

export function llmProvider(): "anthropic" | "fake" {
  if (process.env.LLM_PROVIDER === "fake" || process.env.VITEST) return "fake";
  return process.env.ANTHROPIC_API_KEY ? "anthropic" : "fake";
}

/** Short stable hash of an input, used to name fixtures and cache results. */
export const inputHash = (input: string) => createHash("sha256").update(input).digest("hex").slice(0, 16);

// Number of calls made through the fake provider (tests assert caching with it).
let fakeCalls = 0;
export const fakeCallCount = () => fakeCalls;
export const resetFakeCallCount = () => {
  fakeCalls = 0;
};

export async function extract<T>(schema: ZodType<T>, input: string, opts: ExtractOptions<T>): Promise<LlmResult<T>> {
  return llmProvider() === "fake" ? extractFake(schema, input, opts) : extractAnthropic(schema, input, opts);
}

// ---------------------------------------------------------------------------- fake

export const fixturesDir = () => path.join(process.cwd(), "tests", "fixtures", "llm");

function extractFake<T>(schema: ZodType<T>, input: string, opts: ExtractOptions<T>): LlmResult<T> {
  fakeCalls += 1;
  const dir = path.join(fixturesDir(), opts.promptVersion);
  const file = path.join(dir, `${inputHash(input)}.json`);
  let raw: unknown;
  if (existsSync(file)) raw = JSON.parse(readFileSync(file, "utf8"));
  else if (opts.fakeDefault) raw = opts.fakeDefault(input);
  else if (existsSync(path.join(dir, "default.json"))) raw = JSON.parse(readFileSync(path.join(dir, "default.json"), "utf8"));
  else throw new LlmError(`No fake answer for ${opts.promptVersion} (${inputHash(input)}).`);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new LlmError(`Fake answer does not match the schema: ${parsed.error.message}`);
  return {
    data: parsed.data,
    model: "fake-llm",
    provider: "fake",
    usage: { inputTokens: Math.ceil(input.length / 4), outputTokens: Math.ceil(JSON.stringify(raw).length / 4) },
  };
}

// ---------------------------------------------------------------------------- anthropic

async function extractAnthropic<T>(schema: ZodType<T>, input: string, opts: ExtractOptions<T>): Promise<LlmResult<T>> {
  const [{ default: Anthropic }, { zodOutputFormat }] = await Promise.all([
    import("@anthropic-ai/sdk"),
    import("@anthropic-ai/sdk/helpers/zod"),
  ]);
  const client = new Anthropic();
  const model = llmModel();
  const usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
  let lastError = "";

  // One retry: the second attempt carries the validation error of the first.
  for (let attempt = 0; attempt < 2; attempt++) {
    const content = lastError
      ? `${input}\n\n---\nYour previous answer was rejected: ${lastError}\nAnswer again with valid JSON only.`
      : input;
    try {
      const response = await client.messages.parse({
        model,
        max_tokens: 16000,
        system: opts.prompt,
        messages: [{ role: "user", content }],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        output_config: { format: zodOutputFormat(schema as any), effort: "low" },
      });
      usage.inputTokens += response.usage.input_tokens;
      usage.outputTokens += response.usage.output_tokens;
      if (response.stop_reason === "refusal") throw new LlmError("The model declined to process this document.");
      const checked = schema.safeParse(response.parsed_output);
      if (checked.success) return { data: checked.data, model: response.model, usage, provider: "anthropic" };
      lastError = checked.error.message.slice(0, 2000);
    } catch (e) {
      if (e instanceof LlmError) throw e;
      if (e instanceof Anthropic.APIError && e.status !== undefined && e.status < 500 && e.status !== 429) {
        throw new LlmError(`Model call failed (${e.status}): ${e.message}`);
      }
      // parse failures and transient errors: retry once
      lastError = e instanceof Error ? e.message.slice(0, 2000) : String(e);
    }
  }
  throw new LlmError(`Invalid model output after one retry: ${lastError}`);
}
