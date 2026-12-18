// Lead agent runtime (WO-010 §1): a tool-use loop on the Anthropic Messages API, with hard limits (tool calls,
// time, tokens). Every step is stored; a run that hits a limit stops cleanly and keeps the sections it wrote.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { llmModel, llmProvider } from "@/lib/llm";
import { radarDemo } from "@/lib/radar/collect";
import { TOOLS, toolByName, type ToolContext } from "@/lib/agent/tools";
import { OPT_OUT, SECTIONS, SECTION_KEYS, type Sections } from "@/lib/agent/sections";
import { fakeSections } from "@/lib/agent/fake";

export const LIMITS = {
  toolCalls: 25,
  ms: 3 * 60_000,
  tokens: () => Number(process.env.LEAD_AGENT_MAX_TOKENS || 400_000),
};
export const agentModel = () => process.env.LEAD_AGENT_MODEL || llmModel();
export const synthModel = () => process.env.LEAD_AGENT_SYNTH_MODEL || agentModel();

/** Estimated cost in euros from LLM_PRICE_*_PER_MTOK (USD) and EUR_PER_USD (default 0.92); 0 when prices are not set. */
export function costEur(tokensIn: number, tokensOut: number): number {
  const pin = Number(process.env.LLM_PRICE_INPUT_PER_MTOK || NaN), pout = Number(process.env.LLM_PRICE_OUTPUT_PER_MTOK || NaN);
  if (!Number.isFinite(pin) || !Number.isFinite(pout)) return 0;
  const rate = Number(process.env.EUR_PER_USD || 0.92);
  return Math.round(((tokensIn * pin + tokensOut * pout) / 1e6) * rate * 10000) / 10000;
}

type Call = { id: string; name: string; input: unknown };
type Turn = { calls: Call[]; text: string; tokensIn: number; tokensOut: number; model: string; stop: string };
type Result = { id: string; content: string; isError: boolean };
interface Provider { next(results: Result[]): Promise<Turn> }

const SYSTEM = (brief: string) => `Tu prépares, pour un commercial d'Ortal Consulting (cabinet de conseil SAP), un dossier de prospection sur une entreprise française. Tu travailles avec des outils puis tu rédiges le dossier section par section avec write_section. Tu n'envoies jamais rien et tu ne crées aucun enregistrement : un humain relit tout.

${brief}

Méthode :
1. Lis les éléments du radar (search_evidence), l'historique CRM (crm_history), le registre (company_register) ; cherche du neuf si utile (search_sources) ; lis une page seulement si elle apporte un fait (read_url, domaines limités).
2. Cherche les consultants Ortal adaptés (bench_match) sur les modules SAP en jeu.
3. Écris les neuf sections, dans l'ordre : ${SECTIONS.map((s) => `${s.key} (${s.title} : ${s.help})`).join(" ; ")}.

Règles de rédaction (en français, phrases courtes) :
- Chaque phrase factuelle se termine par sa source : [#idDeLElement] pour un élément du radar (ids donnés par search_evidence ou search_sources), [crm] pour une donnée du CRM, [équipe] pour un consultant ou une disponibilité d'Ortal, sinon [hypothèse]. Jamais de fait sans source.
- Un nom de personne seulement s'il figure dans une source professionnelle publique, avec cette source ; sinon un rôle (« DSI », « directeur financier »).
- Les brouillons (drafts) : un e-mail court et une note courte, citant un élément réel avec sa source, chacun terminé par cette phrase exacte : « ${OPT_OUT} »
- Si write_section renvoie une erreur, corrige la section une fois puis passe à la suite.
- Arrête-toi après la neuvième section.`;

function anthropicProvider(brief: string): Provider {
  const messages: Record<string, unknown>[] = [{ role: "user", content: "Prépare le dossier." }];
  let lastContent: unknown[] | null = null;
  let writing = false;
  const tools = TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: z.toJSONSchema(t.input, { target: "draft-7" }) as Record<string, unknown> }));
  return {
    async next(results) {
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      const client = new Anthropic();
      if (lastContent) {
        messages.push({ role: "assistant", content: lastContent });
        messages.push({ role: "user", content: results.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: r.content, is_error: r.isError })) });
      }
      // D11: a larger model may write the sections, the research stays on the default model
      const model = writing ? synthModel() : agentModel();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r: any = await client.messages.create({ model, max_tokens: 8000, system: SYSTEM(brief), tools: tools as any, messages: messages as any });
      lastContent = r.content;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const calls: Call[] = r.content.filter((b: any) => b.type === "tool_use").map((b: any) => ({ id: b.id, name: b.name, input: b.input }));
      if (calls.some((c) => c.name === "write_section")) writing = true;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { calls, text: r.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n"), tokensIn: r.usage.input_tokens, tokensOut: r.usage.output_tokens, model: r.model, stop: r.stop_reason };
    },
  };
}

/**
 * Fake provider: a scripted sequence of tool calls (tests/fixtures/agent/<script>.json, default "default"); the step
 * { "write": "all" } (or a list of keys, « summary,picture ») writes the sections from what the earlier tools returned.
 */
function fakeProvider(script: string, ctx: { accountId: string }): Provider {
  const file = path.join(process.cwd(), "tests", "fixtures", "agent", `${script}.json`);
  const steps = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).steps : [{ tool: "search_evidence", input: {} }, { write: "all" }]) as ({ tool: string; input: unknown } | { write: string })[];
  const seen: Record<string, unknown> = {};
  let i = 0, n = 0;
  let pending: Call[] = [];
  return {
    async next(results) {
      for (const r of results) {
        const c = pending.find((p) => p.id === r.id);
        if (c && !r.isError) seen[c.name] = JSON.parse(r.content);
      }
      if (i >= steps.length) return { calls: [], text: "Dossier terminé.", tokensIn: 0, tokensOut: 0, model: "fake-agent", stop: "end_turn" };
      const s = steps[i++];
      if ("write" in s) {
        const sections = await fakeSections(ctx.accountId, seen);
        const keys = s.write === "all" ? SECTION_KEYS : SECTION_KEYS.filter((k) => s.write.split(",").includes(k));
        pending = keys.map((key) => ({ id: `fake-${++n}`, name: "write_section", input: { key, content: sections[key] } }));
      } else {
        pending = [{ id: `fake-${++n}`, name: s.tool, input: s.input }];
      }
      return { calls: pending, text: "", tokensIn: 400, tokensOut: 150, model: "fake-agent", stop: "tool_use" };
    },
  };
}

/** Short brief of the account for the system prompt. */
async function brief(accountId: string) {
  const a = await prisma.account.findUniqueOrThrow({ where: { id: accountId }, select: { name: true, siren: true, status: true, sector: true, city: true, heat: true, sapPicture: true } });
  const p = a.sapPicture as { installedBase?: { product: string }[]; project?: { label: string } | null; pressure?: { label: string } } | null;
  return `Entreprise : ${a.name}${a.siren ? ` (SIREN ${a.siren})` : ""} · ${a.status === "CLIENT" ? "déjà cliente d'Ortal" : "prospect"}${a.sector ? ` · ${a.sector}` : ""}${a.city ? ` · ${a.city}` : ""}. Chaleur radar : ${a.heat ?? "—"}/100. Base installée connue : ${p?.installedBase?.map((b) => b.product).join(", ") || "inconnue"}. Projet : ${p?.project?.label ?? "aucun connu"}. ${p?.pressure?.label ?? ""}`;
}

export async function runLeadAgent(runId: string, opts: { script?: string; now?: Date } = {}) {
  const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: runId }, include: { leadFile: true } });
  const file = run.leadFile!;
  const ctx: ToolContext = { accountId: run.accountId, leadFileId: file.id, now: opts.now ?? new Date(), demo: radarDemo() };
  const provider = llmProvider() === "fake" ? fakeProvider(opts.script ?? process.env.LEAD_AGENT_FAKE_SCRIPT ?? "default", { accountId: run.accountId }) : anthropicProvider(await brief(run.accountId));
  const started = Date.now();
  let calls = 0, tokensIn = 0, tokensOut = 0, index = 0;
  let stopReason: string | null = null;
  let model = run.model;
  let results: Result[] = [];
  try {
    for (;;) {
      if (Date.now() - started > LIMITS.ms) { stopReason = "durée maximale atteinte (3 minutes)"; break; }
      const turn = await provider.next(results);
      tokensIn += turn.tokensIn;
      tokensOut += turn.tokensOut;
      model = turn.model;
      if (tokensIn + tokensOut > LIMITS.tokens()) { stopReason = `budget de jetons atteint (${LIMITS.tokens()})`; break; }
      if (!turn.calls.length) break;
      results = [];
      for (const c of turn.calls) {
        if (calls >= LIMITS.toolCalls) { stopReason = `limite de ${LIMITS.toolCalls} appels d'outils atteinte`; break; }
        calls += 1;
        const t0 = Date.now();
        const t = toolByName.get(c.name);
        let output: unknown, isError = false;
        try {
          if (!t) throw new Error(`Outil inconnu : ${c.name}`);
          const parsed = t.input.safeParse(c.input);
          if (!parsed.success) throw new Error(`Entrée invalide : ${parsed.error.message.slice(0, 300)}`);
          output = await t.run(parsed.data, ctx);
        } catch (e) {
          isError = true;
          output = { error: e instanceof Error ? e.message : String(e) };
        }
        const text = JSON.stringify(output);
        results.push({ id: c.id, content: text.slice(0, 20_000), isError });
        await prisma.agentStep.create({
          data: { runId, index: index++, tool: c.name, input: (c.input ?? {}) as Prisma.InputJsonValue, output: JSON.parse(text.length > 4000 ? JSON.stringify({ truncated: text.slice(0, 4000) }) : text), isError, durationMs: Date.now() - t0 },
        });
      }
      if (stopReason) break;
      await prisma.agentRun.update({ where: { id: runId }, data: { tokensIn, tokensOut, model } });
    }
  } catch (e) {
    stopReason = `erreur : ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
    await prisma.agentRun.update({ where: { id: runId }, data: { status: "FAILED", stopReason, finishedAt: new Date(), tokensIn, tokensOut, costEur: costEur(tokensIn, tokensOut), model } });
    return "FAILED" as const;
  }
  const sections = ((await prisma.leadFile.findUniqueOrThrow({ where: { id: file.id } })).sections as Sections) ?? {};
  const complete = SECTION_KEYS.every((k) => sections[k]);
  const status = complete && !stopReason ? "DONE" : "INCOMPLETE";
  if (!complete && !stopReason) stopReason = `sections manquantes : ${SECTION_KEYS.filter((k) => !sections[k]).join(", ")}`;
  await prisma.agentRun.update({ where: { id: runId }, data: { status, stopReason, finishedAt: new Date(), tokensIn, tokensOut, costEur: costEur(tokensIn, tokensOut), model } });
  return status;
}
