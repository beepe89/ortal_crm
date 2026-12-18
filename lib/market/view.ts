// Read side of the signals inbox (/signals): list, detail with evidence, compatible consultants.
import type { Prisma, SignalKind, SignalStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { JobEnrichment } from "@/lib/llm/prompts/job-enrich";
import { requirementsOf, loadBench } from "@/lib/market/pipeline";
import { compatibleConsultants, type ScorePart } from "@/lib/market/scoring";
import { skillLevelLabel } from "@/lib/skill-levels";
import { METHOD_LABELS, SHOW_SCORE, type Evidence } from "@/lib/market/end-client";
import type { EndClientGuessStatus, EndClientMethod } from "@prisma/client";

export const DISMISS_REASONS: Record<string, string> = {
  NOT_SAP: "Pas SAP",
  COMPETITOR: "Concurrent",
  TOO_SMALL: "Trop petit",
  ALREADY_KNOWN: "Déjà connu",
  WRONG_COMPANY: "Mauvaise entreprise",
};
export const PROJECT_LABELS: Record<string, string> = {
  S4_MIGRATION: "Migration S/4HANA", ROLLOUT: "Rollout", UPGRADE: "Montée de version", RUN_AMS: "Run / TMA", GREENFIELD: "Nouvelle implémentation", OTHER: "Autre projet SAP",
};
export const CONTRACT_LABELS: Record<string, string> = { CDI: "CDI", CDD: "CDD", FREELANCE: "Freelance", OTHER: "Autre" };
export const POSTER_LABELS: Record<string, string> = { END_CLIENT: "Client final", IT_SERVICES: "ESN", RECRUITMENT_AGENCY: "Cabinet de recrutement", PLATFORM: "Plateforme freelance", UMBRELLA: "Société de portage", UNKNOWN: "Non identifié" };
export const REMOTE_LABELS: Record<string, string> = { NONE: "Sur site", PARTIAL: "Télétravail partiel", FULL: "Télétravail complet" };
export const STATUS_LABELS: Record<SignalStatus, string> = { OPEN: "À traiter", CONVERTED: "Converti", DISMISSED: "Ignoré", SNOOZED: "Reporté", WATCHED: "Suivi" };
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`.replace(/^./, (c) => c.toUpperCase());
const shortModule = (n: string) => n.replace(/^SAP /, "");

export type ListFilter = { kind?: SignalKind; view: "inbox" | "done"; endClient?: boolean };

/** Signals to handle: OPEN, WATCHED and snoozes that ended. "done": converted, dismissed, still snoozed. */
export function listWhere(f: ListFilter, now: Date): Prisma.MarketSignalWhereInput {
  const inbox: Prisma.MarketSignalWhereInput = { OR: [{ status: { in: ["OPEN", "WATCHED"] } }, { status: "SNOOZED", snoozedUntil: { lte: now } }] };
  const done: Prisma.MarketSignalWhereInput = { OR: [{ status: { in: ["CONVERTED", "DISMISSED"] } }, { status: "SNOOZED", snoozedUntil: { gt: now } }] };
  return { ...(f.view === "inbox" ? inbox : done), ...(f.kind ? { kind: f.kind } : {}) };
}

export const openSignalCount = (now = new Date()) => prisma.marketSignal.count({ where: listWhere({ view: "inbox" }, now) });

const readings = (postings: { enrichment: Prisma.JsonValue }[]) =>
  postings.map((p) => JobEnrichment.safeParse(p.enrichment)).filter((r) => r.success).map((r) => r.data!);

/** Short line under the company in the list ("Migration S/4HANA · FI-CO, SD"). */
export function shortLine(postings: { title: string; enrichment: Prisma.JsonValue }[], endClients: string[]): string {
  const e = readings(postings);
  const project = e.map((x) => x.projectType.value).find((v) => v && v !== "OTHER");
  const modules = [...new Set(e.flatMap((x) => x.skills.map((s) => shortModule(s.name))))].slice(0, 3);
  const contract = e.map((x) => x.contractType.value).find(Boolean);
  const head = project ? PROJECT_LABELS[project] : contract ? `${CONTRACT_LABELS[contract]} ${postings[0]?.title.replace(/\s*\(H\/F\).*$/i, "").toLowerCase()}` : postings[0]?.title ?? "";
  return [head, modules.join(", "), endClients.length ? `pour ${endClients.join(", ")}` : ""].filter(Boolean).join(" · ");
}

/** End client shown on an intermediary signal: the confirmed one, else the best proposal at 70 or above. */
export function topEndClient(guesses: { companyName: string; score: number; status: EndClientGuessStatus }[]) {
  const confirmed = guesses.find((g) => g.status === "CONFIRMED");
  if (confirmed) return { name: confirmed.companyName, score: confirmed.score, confirmed: true };
  const best = guesses.filter((g) => g.status === "PROPOSED").sort((a, b) => b.score - a.score)[0];
  return best && best.score >= SHOW_SCORE ? { name: best.companyName, score: best.score, confirmed: false } : null;
}

export async function loadSignalList(f: ListFilter, now: Date) {
  const rows = await prisma.marketSignal.findMany({
    where: { ...listWhere(f, now), ...(f.endClient ? { kind: "INTERMEDIARY" as const } : {}) },
    orderBy: [{ score: "desc" }, { lastSeenAt: "desc" }],
    include: {
      postings: {
        where: { status: "ENRICHED" },
        select: { title: true, enrichment: true, posterType: true, endClientGuesses: { where: { status: { in: ["PROPOSED", "CONFIRMED"] } }, select: { companyName: true, score: true, status: true } } },
      },
    },
  });
  const list = rows.map((s) => ({
    ...s,
    line: shortLine(s.postings, s.endClients),
    offers: s.postings.length,
    endClient: s.kind === "INTERMEDIARY" ? topEndClient(s.postings.flatMap((p) => p.endClientGuesses)) : null,
  }));
  return f.endClient ? list.filter((s) => s.endClient) : list;
}

export type GuessView = {
  id: string; // the posting-level guess the buttons act on
  companyName: string;
  score: number;
  method: EndClientMethod;
  methodLabel: string;
  status: EndClientGuessStatus;
  siren: string | null;
  accountId: string | null;
  evidence: Evidence[];
  decidedBy: string | null;
  decidedAt: Date | null;
  convertedAt: Date | null;
  opportunityId: string | null;
};
export type MissionView = { key: string; postings: { id: string; title: string; url: string }[]; guesses: GuessView[]; rejected: number; clues: string[] };

/** « Client final probable »: one block per mission of the signal, the guesses merged across its postings. */
export async function loadEndClientMissions(postingIds: string[]): Promise<MissionView[]> {
  const postings = await prisma.jobPosting.findMany({
    where: { id: { in: postingIds } },
    select: {
      id: true, title: true, url: true, missionKey: true, enrichment: true,
      endClientGuesses: { include: { decidedBy: { select: { name: true } } }, orderBy: { score: "desc" } },
    },
    orderBy: { publishedAt: "asc" },
  });
  const byMission = new Map<string, typeof postings>();
  for (const p of postings) byMission.set(p.missionKey ?? p.id, [...(byMission.get(p.missionKey ?? p.id) ?? []), p]);
  return [...byMission.entries()].map(([key, ps]) => {
    const merged = new Map<string, GuessView>();
    let rejected = 0;
    for (const g of ps.flatMap((p) => p.endClientGuesses)) {
      if (g.status === "REJECTED") { if (!g.propagated) rejected += 1; continue; }
      const cur = merged.get(g.nameKey);
      const ev = (g.evidence as unknown as Evidence[]) ?? [];
      if (!cur) {
        merged.set(g.nameKey, { id: g.id, companyName: g.companyName, score: g.score, method: g.method, methodLabel: METHOD_LABELS[g.method], status: g.status, siren: g.siren, accountId: g.accountId, evidence: ev, decidedBy: g.decidedBy?.name ?? null, decidedAt: g.decidedAt, convertedAt: g.convertedAt, opportunityId: g.opportunityId });
      } else {
        // the best-scored, non-propagated guess leads; evidence is the union
        if (g.score > cur.score || (cur.status !== "CONFIRMED" && g.status === "CONFIRMED")) Object.assign(cur, { id: g.id, score: Math.max(cur.score, g.score), method: g.method, methodLabel: METHOD_LABELS[g.method], status: g.status === "CONFIRMED" ? "CONFIRMED" : cur.status });
        if (g.status === "CONFIRMED" && !g.propagated) Object.assign(cur, { id: g.id, decidedBy: g.decidedBy?.name ?? cur.decidedBy, decidedAt: g.decidedAt });
        cur.convertedAt ??= g.convertedAt;
        cur.opportunityId ??= g.opportunityId;
        cur.siren ??= g.siren;
        for (const x of ev) if (!cur.evidence.some((y) => y.text === x.text)) cur.evidence.push(x);
      }
    }
    const guesses = [...merged.values()].sort((a, b) => (a.status === "CONFIRMED" ? -1 : b.status === "CONFIRMED" ? 1 : b.score - a.score));
    const confirmed = guesses.find((g) => g.status === "CONFIRMED");
    const e = readings(ps).find((x) => x.clues);
    const c = e?.clues;
    const clues = c
      ? [
          c.sector.value && `secteur « ${c.sector.value} »`,
          c.companySize.value && `taille ${c.companySize.value}`,
          (c.site.name || c.site.city || c.site.department) && `site ${[c.site.name, c.site.city, c.site.department && `(${c.site.department})`].filter(Boolean).join(" ")}`,
          c.program.value,
          ...c.descriptors.map((d) => `« ${d.value} »`),
        ].filter((x): x is string => !!x)
      : [];
    return { key, postings: ps.map((p) => ({ id: p.id, title: p.title, url: p.url })), guesses: confirmed ? [confirmed] : guesses.slice(0, 3), rejected, clues };
  });
}

export type EvidenceRow = { field: string; value: string; evidence: string };

/** "Ce que l'IA a lu": for each field, the first offer stating it, with its quote; fields without a quote are not shown. */
export function evidenceRows(e: JobEnrichment[], kind: SignalKind): EvidenceRow[] {
  const rows: EvidenceRow[] = [];
  const first = <T>(get: (x: JobEnrichment) => { value: T | null; evidence: string | null }) => e.map(get).find((f) => f.value !== null && f.evidence);
  const add = (field: string, f: { value: unknown; evidence: string | null } | undefined, label: (v: never) => string) => {
    if (f && f.value !== null && f.evidence) rows.push({ field, value: label(f.value as never), evidence: f.evidence });
  };
  add("Projet", first((x) => x.projectType), (v: string) => PROJECT_LABELS[v] ?? v);
  const skills = new Map<string, { level: number; evidence: string }>();
  for (const x of e) for (const s of x.skills) if (!skills.has(s.name) || skills.get(s.name)!.level < s.level) skills.set(s.name, { level: s.level, evidence: s.evidence });
  if (skills.size) {
    const list = [...skills.entries()];
    rows.push({ field: "Modules", value: list.map(([n, s]) => `${shortModule(n)} ${skillLevelLabel(s.level)}`).join(", "), evidence: list[0][1].evidence });
  }
  add("Démarrage", first((x) => x.startDate), (v: string) => (/^\d{4}-\d{2}$/.test(v) ? monthLabel(v) : v));
  add("Annonceur", first((x) => x.posterType), (v: string) => POSTER_LABELS[v] ?? v);
  if (kind === "INTERMEDIARY") add("Client final", first((x) => x.endClient), (v: string) => v);
  add("Contrat", first((x) => x.contractType), (v: string) => CONTRACT_LABELS[v] ?? v);
  add("Séniorité", first((x) => x.seniority), (v: string) => v);
  add("Durée", first((x) => x.durationMonths), (v: number) => `${v} mois`);
  add("TJM annoncé", first((x) => x.dailyRate), (v: number) => `${v} €`);
  add("Télétravail", first((x) => x.remote), (v: string) => REMOTE_LABELS[v] ?? v);
  return rows;
}

export async function loadSignalDetail(id: string, now: Date) {
  const s = await prisma.marketSignal.findUnique({
    where: { id },
    include: {
      postings: { orderBy: { publishedAt: "desc" }, include: { duplicates: { select: { source: true, url: true } } } },
      account: { include: { missions: { where: { status: "ACTIVE" }, include: { staffings: { select: { consultantId: true } } } } } },
      opportunity: { select: { id: true, title: true } },
      convertedBy: { select: { name: true } },
      dismissedBy: { select: { name: true } },
    },
  });
  if (!s) return null;
  const enriched = s.postings.filter((p) => p.status === "ENRICHED");
  const e = readings(enriched);
  const [catalog, aliases, bench] = await Promise.all([
    prisma.skill.findMany({ select: { id: true, name: true } }),
    prisma.skillAlias.findMany({ select: { alias: true, skillId: true } }),
    loadBench(),
  ]);
  const { requirements, unmapped } = requirementsOf(e, catalog, aliases);
  const starts = e.map((x) => x.startDate.value).filter((v): v is string => !!v && /^\d{4}-\d{2}$/.test(v)).sort();
  const start = starts[0] ? new Date(`${starts[0]}-01T00:00:00Z`) : now;
  const compatible = compatibleConsultants(requirements, bench, start > now ? start : now, now).slice(0, 4);
  const skillNames = new Map(catalog.map((c) => [c.id, c.name]));
  const fitSkills = new Map(bench.map((b) => [b.id, requirements.filter((r) => (b.levels.get(r.skillId) ?? 0) >= r.levelRequired - 1).map((r) => `${skillNames.get(r.skillId)!.replace(/^S\/4HANA |^SAP /, "").replace(/ \(.*\)$/, "")} ${skillLevelLabel(b.levels.get(r.skillId)!)}`)]));
  const consultantsInMission = new Set(s.account?.missions.flatMap((m) => m.staffings.map((x) => x.consultantId)) ?? []);
  return {
    signal: s,
    breakdown: (s.scoreBreakdown as unknown as ScorePart[]) ?? [],
    evidence: evidenceRows(e, s.kind),
    requirements: requirements.map((r) => ({ ...r, name: skillNames.get(r.skillId)! })),
    unmapped,
    start: starts[0] ?? null,
    durationMonths: Math.max(0, ...e.map((x) => x.durationMonths.value ?? 0)) || null,
    compatible: compatible.map((c) => ({ ...c, skills: fitSkills.get(c.consultantId)?.join(" · ") ?? "", inMission: consultantsInMission.has(c.consultantId) })),
    consultantsInMission: consultantsInMission.size,
    offers: enriched.map((p) => ({ id: p.id, source: p.source, title: p.title, url: p.url, location: p.location, publishedAt: p.publishedAt, alsoOn: p.duplicates.map((d) => d.source) })),
  };
}

/** Precision line (spec F5): converted vs dismissed as "pas SAP" or "mauvaise entreprise", this month, per prompt version. */
export async function precision(now: Date) {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await prisma.marketSignal.findMany({
    where: { OR: [{ convertedAt: { gte: from } }, { dismissedAt: { gte: from }, dismissReason: { in: ["NOT_SAP", "WRONG_COMPANY"] } }] },
    select: { status: true, promptVersion: true },
  });
  const by = new Map<string, { converted: number; wrong: number }>();
  for (const r of rows) {
    const k = r.promptVersion ?? "—";
    const v = by.get(k) ?? { converted: 0, wrong: 0 };
    if (r.status === "CONVERTED") v.converted += 1;
    else v.wrong += 1;
    by.set(k, v);
  }
  return [...by.entries()].map(([version, v]) => ({ version, ...v, rate: v.converted + v.wrong ? Math.round((v.converted / (v.converted + v.wrong)) * 100) : null }));
}
