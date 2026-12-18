// Watched accounts (WO-009 §4): a daily email per watcher listing the new evidence of the accounts they follow,
// each with a « ce qui a changé » paragraph written by the model.
import { prisma } from "@/lib/prisma";
import { extract, fakeCallCount } from "@/lib/llm";
import { appUrl, notify } from "@/lib/notify";
import { RadarChanges, CHANGES_PROMPT, PROMPT_VERSION, fakeChangesDefault, type ChangesInput } from "@/lib/llm/prompts/radar-changes";
import { FACT_LABELS, SOURCE_LABELS, factLine } from "@/lib/radar/labels";
import type { JobStats } from "@/lib/jobs/run";

const day = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long" });

export async function runRadarWatch(now: Date): Promise<JobStats> {
  const watches = await prisma.accountWatch.findMany({ include: { user: true, account: { select: { id: true, name: true, heat: true } } } });
  const stats = { watches: watches.length, accounts: 0, sent: 0, duplicates: 0, failed: 0, llmCalls: 0, tokensIn: 0, tokensOut: 0 };
  const fakeBefore = fakeCallCount();
  const summaries = new Map<string, { text: string; count: number }>(); // per account and window start, shared by watchers
  const byUser = new Map<string, { user: (typeof watches)[number]["user"]; blocks: string[]; watchIds: string[] }>();
  for (const w of watches) {
    if (!w.user.active) continue;
    const since = w.lastNotifiedAt ?? w.createdAt;
    const evidences = await prisma.evidence.findMany({ where: { accountId: w.accountId, createdAt: { gt: since } }, include: { facts: true }, orderBy: { publishedAt: "asc" } });
    if (!evidences.length) continue;
    const key = `${w.accountId}|${since.toISOString()}`;
    let s = summaries.get(key);
    if (!s) {
      const input: ChangesInput = {
        company: w.account.name,
        items: evidences.map((e) => ({ source: SOURCE_LABELS[e.source], date: day(e.publishedAt), title: e.title, facts: e.facts.map((f) => `${FACT_LABELS[f.type]} : ${factLine(f.type, f.data as Record<string, unknown>)}`) })),
      };
      const r = await extract(RadarChanges, JSON.stringify(input), { prompt: CHANGES_PROMPT, promptVersion: PROMPT_VERSION, fakeDefault: fakeChangesDefault });
      stats.llmCalls += 1;
      stats.tokensIn += r.usage.inputTokens;
      stats.tokensOut += r.usage.outputTokens;
      s = { text: r.data.summary, count: evidences.length };
      summaries.set(key, s);
      stats.accounts += 1;
    }
    const u = byUser.get(w.userId) ?? { user: w.user, blocks: [], watchIds: [] };
    u.blocks.push([`${w.account.name} (chaleur ${w.account.heat ?? "—"}) — ${s.count} nouvel${s.count > 1 ? "s" : ""} élément${s.count > 1 ? "s" : ""}`, s.text, appUrl(`/accounts/${w.accountId}?tab=radar`)].join("\n"));
    u.watchIds.push(w.accountId);
    byUser.set(w.userId, u);
  }
  const today = now.toISOString().slice(0, 10);
  for (const [userId, u] of byUser) {
    const r = await notify({
      userId, to: u.user.email, type: "radar.watch", dedupKey: `radar.watch:${userId}:${today}`, payload: { accounts: u.watchIds },
      message: {
        subject: `Radar SAP : du nouveau sur ${u.watchIds.length} compte${u.watchIds.length > 1 ? "s" : ""} suivi${u.watchIds.length > 1 ? "s" : ""}`,
        text: [`Bonjour ${u.user.name.split(" ")[0]},`, "", ...u.blocks.flatMap((b) => [b, ""]), "Ortal CRM"].join("\n"),
      },
    });
    if (r === "sent") stats.sent += 1;
    else if (r === "duplicate") stats.duplicates += 1;
    else stats.failed += 1;
    if (r !== "failed") await prisma.accountWatch.updateMany({ where: { userId, accountId: { in: u.watchIds } }, data: { lastNotifiedAt: now } });
  }
  return { ...stats, providerCalls: fakeCallCount() - fakeBefore };
}
