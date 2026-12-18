// Lead files (WO-010 §3–5): start a run, review section by section, convert once, discard; automatic files (D12).
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { appUrl, notify } from "@/lib/notify";
import { agentModel, runLeadAgent } from "@/lib/agent/runtime";
import { SECTIONS, SECTION_KEYS, citedEvidence, stripMarkers, validateSection, type SectionKey, type Sections } from "@/lib/agent/sections";
import { requirementsOfPicture } from "@/lib/radar/account";
import type { Picture } from "@/lib/radar/picture";
import type { JobStats } from "@/lib/jobs/run";

export class LeadError extends Error {}

const DAY = 86_400_000;

/** Creates the file and its run, then runs the agent in the background (the page polls). */
export async function startLeadFile(accountId: string, userId: string | null, opts: { trigger?: "manual" | "auto"; wait?: boolean; script?: string } = {}) {
  const account = await prisma.account.findUnique({ where: { id: accountId }, select: { id: true, heat: true, heatBreakdown: true } });
  if (!account) throw new LeadError("Compte introuvable.");
  const running = await prisma.agentRun.findFirst({ where: { accountId, status: "RUNNING", startedAt: { gte: new Date(Date.now() - 10 * 60_000) } } });
  if (running) throw new LeadError("Un dossier est déjà en préparation pour ce compte.");
  const run = await prisma.agentRun.create({ data: { accountId, model: agentModel(), trigger: opts.trigger ?? "manual" } });
  // heat components at this moment: the features of the monthly refit (WO-011)
  const values = Object.fromEntries(((account.heatBreakdown as { key: string; value: number }[] | null) ?? []).map((b) => [b.key, b.value]));
  const file = await prisma.leadFile.create({ data: { accountId, runId: run.id, sections: {}, heatAtCreation: account.heat, heatValuesAtCreation: values, createdById: userId } });
  if (userId) await audit(userId, "lead.start", { type: "LeadFile", id: file.id }, { accountId });
  const p = runLeadAgent(run.id, { script: opts.script }).catch(async (e) => {
    await prisma.agentRun.update({ where: { id: run.id }, data: { status: "FAILED", stopReason: e instanceof Error ? e.message.slice(0, 300) : String(e), finishedAt: new Date() } });
  });
  if (opts.wait) await p;
  return file;
}

async function knownEvidence(accountId: string) {
  return new Set((await prisma.evidence.findMany({ where: { accountId }, select: { id: true } })).map((e) => e.id));
}

/** A person rewrites a section: validated again, and its validation is reset. */
export async function editSection(fileId: string, key: SectionKey, content: string, userId: string) {
  const f = await prisma.leadFile.findUnique({ where: { id: fileId } });
  if (!f) throw new LeadError("Dossier introuvable.");
  if (f.status === "CONVERTED" || f.status === "DISCARDED") throw new LeadError("Ce dossier est clos.");
  const sections = (f.sections as Sections) ?? {};
  const def = SECTIONS.find((s) => s.key === key)!;
  const issues = validateSection(key, content, await knownEvidence(f.accountId));
  sections[key] = { title: def.title, content: content.trim(), sources: citedEvidence(content), issues, editedAt: new Date().toISOString(), validatedAt: null, validatedById: null };
  await prisma.leadFile.update({ where: { id: f.id }, data: { sections: sections as unknown as Prisma.InputJsonValue, status: "DRAFT" } });
  await audit(userId, "lead.edit", { type: "LeadFile", id: f.id }, { section: key });
  return issues;
}

/** « Valider la section »: refused while the section has problems. */
export async function validateLeadSection(fileId: string, key: SectionKey, userId: string) {
  const f = await prisma.leadFile.findUnique({ where: { id: fileId } });
  if (!f) throw new LeadError("Dossier introuvable.");
  const sections = (f.sections as Sections) ?? {};
  const s = sections[key];
  if (!s) throw new LeadError("Section absente.");
  const issues = validateSection(key, s.content, await knownEvidence(f.accountId));
  if (issues.length) throw new LeadError(`Section à corriger avant validation : ${issues[0]}`);
  sections[key] = { ...s, issues: [], validatedAt: new Date().toISOString(), validatedById: userId };
  const all = SECTION_KEYS.every((k) => sections[k]?.validatedAt);
  await prisma.leadFile.update({ where: { id: f.id }, data: { sections: sections as unknown as Prisma.InputJsonValue, ...(all ? { status: "REVIEWED", reviewedById: userId } : {}) } });
  return all;
}

/** « Convertir en opportunité »: every section validated; one opportunity, once. */
export async function convertLeadFile(fileId: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const f = await tx.leadFile.findUnique({ where: { id: fileId }, include: { account: { include: { contacts: { where: { active: true }, select: { id: true } } } } } });
    if (!f) throw new LeadError("Dossier introuvable.");
    const sections = (f.sections as Sections) ?? {};
    if (!SECTION_KEYS.every((k) => sections[k]?.validatedAt)) throw new LeadError("Valide chaque section avant de convertir.");
    const claimed = await tx.leadFile.updateMany({ where: { id: f.id, status: { in: ["DRAFT", "REVIEWED"] }, opportunityId: null }, data: { status: "CONVERTED", reviewedById: userId } });
    if (claimed.count !== 1) throw new LeadError("Ce dossier a déjà été converti ou écarté.");
    const [catalog, aliases] = await Promise.all([tx.skill.findMany({ select: { id: true, name: true } }), tx.skillAlias.findMany({ select: { alias: true, skillId: true } })]);
    const picture = f.account.sapPicture as Picture | null;
    const reqs = picture ? requirementsOfPicture(picture, catalog, aliases) : [];
    const need = stripMarkers(sections.need?.content ?? "").split("\n")[0].slice(0, 140);
    const text = (k: SectionKey) => stripMarkers(sections[k]?.content ?? "");
    const opp = await tx.opportunity.create({
      data: {
        title: `Dossier radar — ${need || f.account.name}`.slice(0, 200),
        accountId: f.accountId, stage: "LEAD", source: "Radar SAP", ownerId: userId,
        description: [
          `Créée depuis le dossier de prospection du ${f.createdAt.toISOString().slice(0, 10)} (chaleur ${f.heatAtCreation ?? "—"}).`,
          "", "Résumé :", text("summary"), "", "Plan d'approche :", text("plan"), "", "Questions de qualification :", text("questions"), "", "Brouillons :", text("drafts"),
          "", `Dossier complet : ${appUrl(`/leads/${f.id}`)}`,
        ].join("\n"),
        requiredSkills: { create: reqs.map((r) => ({ skillId: r.skillId, levelRequired: r.levelRequired, headcount: r.headcount })) },
        contacts: { create: f.account.contacts.map((c) => ({ contactId: c.id, role: "OTHER" as const })) },
      },
    });
    await tx.leadFile.update({ where: { id: f.id }, data: { opportunityId: opp.id } });
    await audit(userId, "lead.convert", { type: "LeadFile", id: f.id }, { opportunityId: opp.id }, tx);
    await audit(userId, "opportunity.create", { type: "Opportunity", id: opp.id }, { title: opp.title, from: "lead_file" }, tx);
    return opp.id;
  });
}

export async function discardLeadFile(fileId: string, reason: string, userId: string) {
  if (!reason.trim()) throw new LeadError("Indique un motif.");
  const r = await prisma.leadFile.updateMany({ where: { id: fileId, status: { in: ["DRAFT", "REVIEWED"] } }, data: { status: "DISCARDED", discardReason: reason.trim().slice(0, 300), reviewedById: userId } });
  if (r.count !== 1) throw new LeadError("Ce dossier est déjà clos.");
  await audit(userId, "lead.discard", { type: "LeadFile", id: fileId }, { reason });
}

/** D12: files prepared automatically for accounts at heat 75 or more with no file in the last 30 days, at most LEAD_AGENT_DAILY_MAX a day. */
export async function runLeadAuto(now: Date): Promise<JobStats> {
  const max = Number(process.env.LEAD_AGENT_DAILY_MAX || 5);
  const candidates = await prisma.account.findMany({
    where: { heat: { gte: 75 }, leadFiles: { none: { createdAt: { gte: new Date(now.getTime() - 30 * DAY) } } } },
    select: { id: true, name: true, heat: true }, orderBy: { heat: "desc" }, take: Math.max(0, max),
  });
  const files = [];
  for (const a of candidates) {
    try {
      files.push({ ...(await startLeadFile(a.id, null, { trigger: "auto", wait: true })), name: a.name, heat: a.heat });
    } catch {
      // one failure does not stop the others
    }
  }
  let sent = 0;
  if (files.length) {
    const users = await prisma.user.findMany({ where: { active: true, role: { in: ["ADMIN", "COMMERCIAL"] } } });
    const day = now.toISOString().slice(0, 10);
    for (const u of users) {
      const r = await notify({
        userId: u.id, to: u.email, type: "lead.auto", dedupKey: `lead.auto:${u.id}:${day}`, payload: { files: files.map((f) => f.id) },
        message: {
          subject: `Radar SAP : ${files.length} dossier${files.length > 1 ? "s" : ""} de prospection préparé${files.length > 1 ? "s" : ""}`,
          text: [`Bonjour ${u.name.split(" ")[0]},`, "", "L'agent a préparé ces dossiers pour des comptes qui ont dépassé 75 de chaleur. Rien n'est envoyé ni créé sans toi :", "", ...files.map((f) => `- ${f.name} (chaleur ${f.heat}) : ${appUrl(`/leads/${f.id}`)}`), "", "Ortal CRM"].join("\n"),
        },
      });
      if (r === "sent") sent += 1;
    }
  }
  return { candidates: candidates.length, files: files.length, sent };
}
