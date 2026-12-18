// "Créer l'opportunité" (spec F5 step 8): one transaction that claims the signal (so a second
// conversion fails), reuses or creates the PROSPECT account, and creates a LEAD opportunity with
// the required skills and the offer links.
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

    const e = s.postings.map((p) => JobEnrichment.safeParse(p.enrichment)).filter((r) => r.success).map((r) => r.data!);
    const [catalog, aliases] = await Promise.all([tx.skill.findMany({ select: { id: true, name: true } }), tx.skillAlias.findMany({ select: { alias: true, skillId: true } })]);
    const { requirements, unmapped } = requirementsOf(e, catalog, aliases);
    const project = e.map((x) => x.projectType.value).find((v) => v && v !== "OTHER");
    const modules = [...new Set(e.flatMap((x) => x.skills.map((k) => k.name.replace(/^SAP /, ""))))].slice(0, 3);
    const starts = e.map((x) => x.startDate.value).filter((v): v is string => !!v && /^\d{4}-\d{2}$/.test(v)).sort();
    const duration = Math.max(0, ...e.map((x) => x.durationMonths.value ?? 0)) || null;
    const title = [project ? PROJECT_LABELS[project] : "Besoin SAP", modules.length ? `renfort ${modules.join(", ")}` : null].filter(Boolean).join(" — ");
    const description = [
      `Créée depuis un signal de veille (score ${s.score}).`,
      s.summary,
      ...(unmapped.length ? [`Compétences hors catalogue : ${unmapped.join(", ")}.`] : []),
      "",
      "Offres sources :",
      ...s.postings.map((p) => `- ${SOURCE_LABELS[p.source] ?? p.source} · ${p.title} : ${p.url}`),
    ].join("\n");

    const opp = await tx.opportunity.create({
      data: {
        title: `${title}`.slice(0, 200),
        accountId: account.id,
        stage: "LEAD",
        source: "Signal IA",
        description,
        expectedStart: starts[0] ? new Date(`${starts[0]}-01T00:00:00Z`) : null,
        durationMonths: duration,
        ownerId: userId,
        requiredSkills: { create: requirements.map((r) => ({ skillId: r.skillId, levelRequired: r.levelRequired, headcount: r.headcount })) },
      },
    });
    await tx.marketSignal.update({ where: { id: s.id }, data: { opportunityId: opp.id, accountId: account.id } });
    await audit(userId, "signal.convert", { type: "MarketSignal", id: s.id }, { opportunityId: opp.id, accountId: account.id, createdAccount, score: s.score }, tx);
    await audit(userId, "opportunity.create", { type: "Opportunity", id: opp.id }, { title: opp.title, from: "signal" }, tx);
    return { opportunityId: opp.id, accountId: account.id, createdAccount };
  });
}
