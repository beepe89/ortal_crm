// "Créer l'opportunité" (spec F5 step 8): one transaction that claims the signal (so a second
// conversion fails), reuses or creates the PROSPECT account, and creates a LEAD opportunity with
// the required skills and the offer links.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { JobEnrichment } from "@/lib/llm/prompts/job-enrich";
import { requirementsOf } from "@/lib/market/pipeline";
import { PROJECT_LABELS } from "@/lib/market/view";
import { SOURCE_LABELS } from "@/lib/market/sources";
import { companyKey } from "@/lib/market/normalize";

export class ConvertError extends Error {}

export async function convertSignal(signalId: string, userId: string, opts: { useSiren: boolean }) {
  return prisma.$transaction(async (tx) => {
    const s = await tx.marketSignal.findUnique({ where: { id: signalId }, include: { postings: { where: { status: "ENRICHED" }, orderBy: { publishedAt: "asc" } } } });
    if (!s) throw new ConvertError("Signal introuvable.");
    // claim first: only one conversion can move the row out of these statuses
    const claimed = await tx.marketSignal.updateMany({
      where: { id: s.id, status: { in: ["OPEN", "WATCHED", "SNOOZED"] }, opportunityId: null },
      data: { status: "CONVERTED", convertedAt: new Date(), convertedById: userId },
    });
    if (claimed.count !== 1) throw new ConvertError("Ce signal a déjà été traité.");

    const siren = opts.useSiren ? s.siren : null;
    let account =
      (s.accountId ? await tx.account.findUnique({ where: { id: s.accountId } }) : null) ??
      (siren ? await tx.account.findUnique({ where: { siren } }) : null) ??
      (await tx.account.findMany({ select: { id: true, name: true, siren: true, status: true } })).find((a) => companyKey(a.name) === s.companyKey) ??
      null;
    let createdAccount = false;
    if (!account) {
      account = await tx.account.create({ data: { name: s.companyName, status: "PROSPECT", siren, ownerId: userId, notes: "Créé depuis un signal de veille." } });
      createdAccount = true;
      await audit(userId, "account.create", { type: "Account", id: account.id }, { name: account.name, from: "signal" }, tx);
    }

    const opp = await createOpportunity(tx, s.postings, account.id, userId, [`Créée depuis un signal de veille (score ${s.score}).`, s.summary]);
    await tx.marketSignal.update({ where: { id: s.id }, data: { opportunityId: opp.id, accountId: account.id } });
    await audit(userId, "signal.convert", { type: "MarketSignal", id: s.id }, { opportunityId: opp.id, accountId: account.id, createdAccount, score: s.score }, tx);
    await audit(userId, "opportunity.create", { type: "Opportunity", id: opp.id }, { title: opp.title, from: "signal" }, tx);
    return { opportunityId: opp.id, accountId: account.id, createdAccount };
  });
}

type Tx = Prisma.TransactionClient;
type SourcePosting = { source: string; title: string; url: string; enrichment: Prisma.JsonValue };

/** LEAD opportunity from a set of postings: skills, start, duration and the offer links in the description. */
async function createOpportunity(tx: Tx, postings: SourcePosting[], accountId: string, userId: string, intro: string[]) {
  const e = postings.map((p) => JobEnrichment.safeParse(p.enrichment)).filter((r) => r.success).map((r) => r.data!);
  const [catalog, aliases] = await Promise.all([tx.skill.findMany({ select: { id: true, name: true } }), tx.skillAlias.findMany({ select: { alias: true, skillId: true } })]);
  const { requirements, unmapped } = requirementsOf(e, catalog, aliases);
  const project = e.map((x) => x.projectType.value).find((v) => v && v !== "OTHER");
  const modules = [...new Set(e.flatMap((x) => x.skills.map((k) => k.name.replace(/^SAP /, ""))))].slice(0, 3);
  const starts = e.map((x) => x.startDate.value).filter((v): v is string => !!v && /^\d{4}-\d{2}$/.test(v)).sort();
  const duration = Math.max(0, ...e.map((x) => x.durationMonths.value ?? 0)) || null;
  const title = [project ? PROJECT_LABELS[project] : "Besoin SAP", modules.length ? `renfort ${modules.join(", ")}` : null].filter(Boolean).join(" — ");
  const description = [
    ...intro,
    ...(unmapped.length ? [`Compétences hors catalogue : ${unmapped.join(", ")}.`] : []),
    "",
    "Offres sources :",
    ...postings.map((p) => `- ${SOURCE_LABELS[p.source] ?? p.source} · ${p.title} : ${p.url}`),
  ].join("\n");
  return tx.opportunity.create({
    data: {
      title: title.slice(0, 200),
      accountId,
      stage: "LEAD",
      source: "Signal IA",
      description,
      expectedStart: starts[0] ? new Date(`${starts[0]}-01T00:00:00Z`) : null,
      durationMonths: duration,
      ownerId: userId,
      requiredSkills: { create: requirements.map((r) => ({ skillId: r.skillId, levelRequired: r.levelRequired, headcount: r.headcount })) },
    },
  });
}

/**
 * « Créer l'opportunité chez <client> » (WO-007 §7): from a confirmed end client, claims the mission (a second
 * conversion fails), reuses or creates the client's PROSPECT account and creates the opportunity from the
 * mission's offers. The intermediary's signal is left as it is.
 */
export async function convertEndClient(guessId: string, userId: string, opts: { useSiren: boolean }) {
  return prisma.$transaction(async (tx) => {
    const g = await tx.endClientGuess.findUnique({ where: { id: guessId } });
    if (!g || g.status !== "CONFIRMED") throw new ConvertError("Confirme d'abord le client final.");
    const scope = g.missionKey ? { missionKey: g.missionKey } : { id: g.id };
    const claimed = await tx.endClientGuess.updateMany({ where: { ...scope, nameKey: g.nameKey, status: "CONFIRMED", convertedAt: null }, data: { convertedAt: new Date() } });
    if (claimed.count < 1) throw new ConvertError("Une opportunité a déjà été créée pour ce client et cette mission.");

    const siren = opts.useSiren ? g.siren : null;
    let account =
      (g.accountId ? await tx.account.findUnique({ where: { id: g.accountId } }) : null) ??
      (siren ? await tx.account.findUnique({ where: { siren } }) : null) ??
      (await tx.account.findMany({ select: { id: true, name: true, siren: true, status: true } })).find((a) => companyKey(a.name) === g.nameKey) ??
      null;
    let createdAccount = false;
    if (!account) {
      account = await tx.account.create({ data: { name: g.companyName, status: "PROSPECT", siren, ownerId: userId, notes: "Créé depuis la veille : client final identifié derrière une offre d'intermédiaire." } });
      createdAccount = true;
      await audit(userId, "account.create", { type: "Account", id: account.id }, { name: account.name, from: "end_client" }, tx);
    }
    const postings = await tx.jobPosting.findMany({
      where: g.missionKey ? { missionKey: g.missionKey, status: "ENRICHED" } : { id: g.postingId },
      orderBy: { publishedAt: "asc" },
      select: { source: true, title: true, url: true, enrichment: true, companyRaw: true },
    });
    const via = [...new Set(postings.map((p) => p.companyRaw).filter((c): c is string => !!c && companyKey(c) !== g.nameKey))];
    const opp = await createOpportunity(tx, postings, account.id, userId, [
      `Client final identifié depuis la veille (score ${g.score}).`,
      via.length ? `Besoin publié par : ${via.join(", ")}.` : "",
    ].filter(Boolean));
    await tx.endClientGuess.updateMany({ where: { ...scope, nameKey: g.nameKey, status: "CONFIRMED" }, data: { opportunityId: opp.id, accountId: account.id } });
    await audit(userId, "signal.end_client_convert", { type: "JobPosting", id: g.postingId }, { opportunityId: opp.id, accountId: account.id, createdAccount, company: g.companyName }, tx);
    await audit(userId, "opportunity.create", { type: "Opportunity", id: opp.id }, { title: opp.title, from: "end_client" }, tx);
    return { opportunityId: opp.id, accountId: account.id, createdAccount };
  });
}
