// Tools of the lead agent (WO-010 §2): typed functions with a zod input. They read the app's data and public
// sources; the only writes are new evidence (search_sources) and the lead file's sections (write_section).
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lookupCompany } from "@/lib/companies";
import { mapSkill } from "@/lib/profile-import";
import { skillFitScore, type Requirement } from "@/lib/matching";
import { availableFrom, freeCapacity } from "@/lib/availability";
import { companyKey } from "@/lib/market/normalize";
import { allowedByRobots, RADAR_UA } from "@/lib/radar/http";
import { articleText, stripHtml } from "@/lib/radar/rss";
import { FACT_LABELS, SOURCE_LABELS, factLine } from "@/lib/radar/labels";
import { collectContext, storeEvidence } from "@/lib/radar/collect";
import { boamp } from "@/lib/radar/sources/boamp";
import { ted } from "@/lib/radar/sources/ted";
import { press } from "@/lib/radar/sources/press";
import { allowedDomains, urlAllowed } from "@/lib/agent/allow";
import { SECTIONS, citedEvidence, validateSection, type SectionKey, type Sections } from "@/lib/agent/sections";

export type ToolContext = { accountId: string; leadFileId: string; now: Date; demo: boolean };
export type Tool<I extends z.ZodTypeAny = z.ZodTypeAny> = { name: string; description: string; input: I; run: (input: z.infer<I>, ctx: ToolContext) => Promise<unknown> };

const DAY = 86_400_000;
const tool = <I extends z.ZodTypeAny>(t: Tool<I>) => t;

async function knownEvidenceIds(accountId: string) {
  return new Set((await prisma.evidence.findMany({ where: { accountId }, select: { id: true } })).map((e) => e.id));
}

/** Do-not-contact hit for the account: its SIREN, its website's domain, or a CRM contact's email or domain. */
export async function doNotContactHit(accountId: string): Promise<string | null> {
  const a = await prisma.account.findUnique({ where: { id: accountId }, select: { siren: true, website: true, contacts: { select: { email: true } } } });
  if (!a) return null;
  const list = await prisma.doNotContact.findMany();
  if (!list.length) return null;
  const domains = [a.website, ...a.contacts.map((c) => c.email?.split("@")[1])].map((d) => d?.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].toLowerCase()).filter(Boolean);
  const emails = a.contacts.map((c) => c.email?.toLowerCase()).filter(Boolean);
  const hit = list.find((d) => (d.siren && d.siren === a.siren) || (d.domain && domains.includes(d.domain.toLowerCase().replace(/^@/, ""))) || (d.email && emails.includes(d.email.toLowerCase())));
  return hit ? hit.reason : null;
}

export const TOOLS = [
  tool({
    name: "search_evidence",
    description: "Pieces of evidence already in the radar for this account, newest first, with their facts and quotes. Use their ids as sources: [#id].",
    input: z.object({ type: z.enum(["SAP_PRODUCT", "PROJECT", "PARTNER", "CONTRACT", "TRIGGER", "HIRING"]).optional(), sinceDays: z.number().int().positive().optional() }),
    run: async (i, ctx) => {
      const rows = await prisma.evidence.findMany({
        where: { accountId: ctx.accountId, ...(i.sinceDays ? { publishedAt: { gte: new Date(ctx.now.getTime() - i.sinceDays * DAY) } } : {}), ...(i.type ? { facts: { some: { type: i.type } } } : {}) },
        include: { facts: true }, orderBy: { publishedAt: "desc" }, take: 30,
      });
      return rows.map((e) => ({
        id: e.id, source: SOURCE_LABELS[e.source], date: e.publishedAt.toISOString().slice(0, 10), title: e.title, url: e.url,
        facts: e.facts.filter((f) => !i.type || f.type === i.type).map((f) => ({ type: FACT_LABELS[f.type], fact: factLine(f.type, f.data as Record<string, unknown>), quote: f.quote })),
      }));
    },
  }),
  tool({
    name: "search_sources",
    description: "Targeted search for this company in public tenders (BOAMP, TED), the radar's press feeds and job postings. New results are saved as evidence and returned with their ids.",
    input: z.object({}),
    run: async (_i, ctx) => {
      const a = await prisma.account.findUniqueOrThrow({ where: { id: ctx.accountId }, select: { name: true, siren: true } });
      const key = companyKey(a.name);
      const cctx = collectContext(ctx.now);
      const since = new Date(ctx.now.getTime() - 365 * DAY);
      const sameCompany = (e: { companyName: string | null; siren: string | null; title: string; rawText: string }) =>
        (!!a.siren && e.siren === a.siren) || (!!e.companyName && companyKey(e.companyName) === key) || companyKey(`${e.title} ${e.rawText}`).includes(key);
      const found = [];
      for (const [label, c] of [["BOAMP", boamp], ["TED", ted]] as const) {
        try {
          found.push(...(await c.collect({ label, config: { terms: ["SAP", a.name] } }, since, cctx)).filter(sameCompany));
        } catch {
          // a source down does not stop the run
        }
      }
      for (const feed of await prisma.radarSource.findMany({ where: { kind: "PRESS", active: true }, take: 12 })) {
        try {
          found.push(...(await press.collect(feed, new Date(ctx.now.getTime() - 90 * DAY), cctx)).filter(sameCompany));
        } catch {
          // idem
        }
      }
      const usage = { llmCalls: 0, tokensIn: 0, tokensOut: 0 };
      const s = await storeEvidence(found, usage, { accountId: ctx.accountId });
      const postings = await prisma.jobPosting.count({ where: { status: "ENRICHED", companyRaw: { contains: a.name.split(" ")[0], mode: "insensitive" }, fetchedAt: { gte: new Date(ctx.now.getTime() - 90 * DAY) } } });
      const newest = await prisma.evidence.findMany({ where: { accountId: ctx.accountId, createdAt: { gte: new Date(ctx.now.getTime() - 60_000) } }, select: { id: true, title: true, source: true } });
      return { searched: ["BOAMP", "TED", "presse", "offres d'emploi"], found: found.length, newEvidence: s.new, jobPostingsLast90Days: postings, new: newest.map((e) => ({ id: e.id, source: SOURCE_LABELS[e.source], title: e.title })) };
    },
  }),
  tool({
    name: "read_url",
    description: "Reads a public web page, only on official sources, the radar's press sites or the company's own website, and only when robots.txt allows it.",
    input: z.object({ url: z.string() }),
    run: async (i, ctx) => {
      const a = await prisma.account.findUniqueOrThrow({ where: { id: ctx.accountId }, select: { website: true } });
      const feeds = (await prisma.radarSource.findMany({ where: { kind: "PRESS" }, select: { config: true } })).map((s) => (s.config as { url?: string }).url ?? "");
      const ok = urlAllowed(i.url, allowedDomains(feeds, a.website));
      if (!ok.ok) throw new Error(ok.reason);
      if (ctx.demo) throw new Error("Lecture de pages désactivée en démonstration.");
      if (!(await allowedByRobots(i.url))) throw new Error("robots.txt n'autorise pas la lecture de cette page.");
      const res = await fetch(i.url, { headers: { "User-Agent": RADAR_UA }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      return { url: i.url, title: stripHtml(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ""), text: articleText(html).slice(0, 8000) };
    },
  }),
  tool({
    name: "company_register",
    description: "Company register (API Recherche d'entreprises): SIREN, legal name, head office.",
    input: z.object({ siren: z.string().optional(), query: z.string().optional() }),
    run: async (i, ctx) => {
      const a = await prisma.account.findUniqueOrThrow({ where: { id: ctx.accountId }, select: { name: true, siren: true } });
      const r = await lookupCompany(i.siren || a.siren ? { siren: i.siren || a.siren! } : { query: i.query || a.name });
      return r.slice(0, 3).map((c) => ({ siren: c.siren, name: c.name, legalForm: c.legalForm, city: c.city, category: c.category ?? null }));
    },
  }),
  tool({
    name: "bench_match",
    description: "Ortal consultants matching SAP modules, with their fit (0–100) and availability.",
    input: z.object({ modules: z.array(z.string()).min(1).max(10) }),
    run: async (i, ctx) => {
      const [catalog, aliases, consultants] = await Promise.all([
        prisma.skill.findMany({ select: { id: true, name: true } }),
        prisma.skillAlias.findMany({ select: { alias: true, skillId: true } }),
        prisma.consultant.findMany({ where: { active: true, user: { active: true } }, include: { user: { select: { name: true } }, skills: { include: { skill: true } }, staffings: { select: { startDate: true, endDate: true, allocation: true } } } }),
      ]);
      const req: Requirement[] = [...new Map(i.modules.map((m) => mapSkill(m, catalog, aliases) ?? mapSkill(`SAP ${m}`, catalog, aliases)).filter((x): x is string => !!x).map((id) => [id, { skillId: id, levelRequired: 2, headcount: 1 }])).values()];
      if (!req.length) return { modules: i.modules, note: "Aucun de ces modules n'est au catalogue des compétences.", consultants: [] };
      const month = new Date(Date.UTC(ctx.now.getUTCFullYear(), ctx.now.getUTCMonth(), 1));
      const rows = consultants.map((c) => ({
        consultantId: c.id, name: c.user.name, title: c.title,
        fit: skillFitScore(req, new Map(c.skills.map((s) => [s.skillId, s.level]))),
        skills: c.skills.filter((s) => req.some((r) => r.skillId === s.skillId)).map((s) => s.skill.name),
        freeThisMonth: freeCapacity(c.staffings, month),
        availableFrom: availableFrom(c.staffings, ctx.now)?.toISOString().slice(0, 10) ?? null,
      }));
      return { modules: i.modules, consultants: rows.filter((r) => r.fit > 0).sort((a, b) => b.fit - a.fit).slice(0, 5) };
    },
  }),
  tool({
    name: "crm_history",
    description: "What Ortal already knows: account status, CRM contacts (roles), past and open opportunities, missions with their consultants, notes.",
    input: z.object({}),
    run: async (_i, ctx) => {
      const a = await prisma.account.findUniqueOrThrow({
        where: { id: ctx.accountId },
        include: {
          contacts: { where: { active: true }, select: { id: true, firstName: true, lastName: true, jobTitle: true } },
          opportunities: { select: { title: true, stage: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 10 },
          missions: { select: { title: true, status: true, startDate: true, endDate: true, staffings: { select: { consultant: { select: { user: { select: { name: true } } } } } } }, take: 10 },
        },
      });
      const comparable = await prisma.mission.findMany({ where: { accountId: { not: ctx.accountId } }, select: { title: true, account: { select: { name: true, sector: true } } }, orderBy: { startDate: "desc" }, take: 8 });
      return {
        account: { name: a.name, status: a.status, sector: a.sector, city: a.city, notes: a.notes },
        contacts: a.contacts.map((c) => ({ id: c.id, name: `${c.firstName ?? ""} ${c.lastName}`.trim(), jobTitle: c.jobTitle })),
        opportunities: a.opportunities.map((o) => ({ title: o.title, stage: o.stage, date: o.createdAt.toISOString().slice(0, 10) })),
        missions: a.missions.map((m) => ({ title: m.title, status: m.status, start: m.startDate.toISOString().slice(0, 10), end: m.endDate?.toISOString().slice(0, 10) ?? null, consultants: m.staffings.map((s) => s.consultant.user.name) })),
        comparableMissions: comparable.map((m) => ({ title: m.title, client: m.account.name, sector: m.account.sector })),
      };
    },
  }),
  tool({
    name: "write_section",
    description: `Saves one section of the lead file. Keys, in order: ${SECTIONS.map((s) => s.key).join(", ")}. Every factual sentence ends with its source: [#evidenceId], [crm], [équipe] or [hypothèse].`,
    input: z.object({ key: z.enum(SECTIONS.map((s) => s.key) as [SectionKey, ...SectionKey[]]), content: z.string().min(1).max(6000) }),
    run: async (i, ctx) => {
      let content = i.content.trim();
      if (i.key === "drafts") {
        const dnc = await doNotContactHit(ctx.accountId);
        if (dnc) content = `Aucun brouillon : cette entreprise ou un de ses contacts figure sur la liste d'opposition (${dnc}).`;
      }
      const issues = validateSection(i.key, content, await knownEvidenceIds(ctx.accountId));
      const file = await prisma.leadFile.findUniqueOrThrow({ where: { id: ctx.leadFileId } });
      const sections = (file.sections as Sections) ?? {};
      const def = SECTIONS.find((s) => s.key === i.key)!;
      sections[i.key] = { title: def.title, content, sources: citedEvidence(content), issues };
      await prisma.leadFile.update({ where: { id: file.id }, data: { sections: sections as unknown as Prisma.InputJsonValue } });
      if (issues.length) throw new Error(`Section enregistrée mais à corriger : ${issues.join(" ")} Réécris-la une fois avec write_section.`);
      return { saved: i.key, sources: citedEvidence(content).length };
    },
  }),
];

export const toolByName = new Map(TOOLS.map((t) => [t.name, t]));
