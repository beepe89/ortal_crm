// Web search for the end client of a mission (WO-007 §5). Off unless END_CLIENT_WEB_SEARCH=true; capped per run.
// Fake provider: tests/fixtures/llm/end-client-web@1/<inputHash>.json, else no company.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { fixturesDir, inputHash, llmModel, llmProvider, type LlmUsage } from "@/lib/llm";

export const WEB_PROMPT_VERSION = "end-client-web@1";

export const WebGuess = z.object({
  companies: z.array(z.object({ name: z.string(), url: z.string(), quote: z.string() })),
});
export type WebGuess = z.infer<typeof WebGuess>;

export const webSearchEnabled = () => process.env.END_CLIENT_WEB_SEARCH === "true";
export const webSearchCap = () => {
  const n = Number(process.env.END_CLIENT_WEB_MAX_PER_RUN ?? 10);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 10;
};

const WEB_PROMPT = `You help a French SAP consulting firm find which company is behind a job offer posted by an intermediary
(IT services firm, freelance platform, umbrella company or recruitment agency). You get the clues the offer gives.

Search the web for companies matching ALL the clues (sector, site, size, programme name, identifying phrases).
Answer with JSON only, in a \`\`\`json block: {"companies":[{"name":"...","url":"...","quote":"..."}]}
- At most 3 companies, most likely first. "url" is the page that supports the match; "quote" is the exact passage of that page.
- Never include the intermediary itself, another IT services firm, a job board or a recruitment agency.
- If nothing matches the clues well, answer {"companies":[]}. A wrong company is worse than none.`;

/** Keeps only well-formed answers: an http(s) URL and a quote for each company, at most three. */
export function cleanWebGuess(g: WebGuess): WebGuess {
  return {
    companies: g.companies
      .filter((c) => c.name.trim() && /^https?:\/\/\S+$/.test(c.url.trim()) && c.quote.trim().length >= 10)
      .slice(0, 3)
      .map((c) => ({ name: c.name.trim(), url: c.url.trim(), quote: c.quote.trim().slice(0, 300) })),
  };
}

export async function searchEndClient(clues: string): Promise<{ data: WebGuess; model: string; usage: LlmUsage }> {
  if (llmProvider() === "fake") {
    const file = path.join(fixturesDir(), WEB_PROMPT_VERSION, `${inputHash(clues)}.json`);
    const raw = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { companies: [] };
    return { data: cleanWebGuess(WebGuess.parse(raw)), model: "fake-llm", usage: { inputTokens: Math.ceil(clues.length / 4), outputTokens: 20 } };
  }
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const model = llmModel();
  // Haiku models use the basic web search tool; newer Sonnet/Opus models take the dynamic-filtering version
  const tool = /haiku/i.test(model)
    ? { type: "web_search_20250305" as const, name: "web_search" as const, max_uses: 3 }
    : { type: "web_search_20260209" as const, name: "web_search" as const, max_uses: 3 };
  const usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const messages: any[] = [{ role: "user", content: clues }];
  let text = "";
  for (let turn = 0; turn < 3; turn++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r: any = await client.messages.create({ model, max_tokens: 4000, system: WEB_PROMPT, tools: [tool] as any, messages });
    usage.inputTokens += r.usage.input_tokens;
    usage.outputTokens += r.usage.output_tokens;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    text = r.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n");
    if (r.stop_reason !== "pause_turn") break;
    // a long server-tool turn paused: send it back so the server continues it
    messages.push({ role: "assistant", content: r.content });
  }
  const json = /```json\s*([\s\S]*?)```/.exec(text)?.[1] ?? /\{[\s\S]*\}/.exec(text)?.[0] ?? '{"companies":[]}';
  let parsed: WebGuess = { companies: [] };
  try {
    const p = WebGuess.safeParse(JSON.parse(json));
    if (p.success) parsed = p.data;
  } catch {
    // unreadable answer: no company rather than a guess
  }
  return { data: cleanWebGuess(parsed), model, usage };
}
