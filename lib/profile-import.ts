// CV / LinkedIn PDF import (spec F4, WO-002 §5): text extraction → LLM extraction → skill mapping →
// proposals diffed against the current profile → apply only what a person accepted.
import type { Consultant, ConsultantSkill, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { extract, inputHash } from "@/lib/llm";
import { CvExtraction, PROMPT_VERSION, cvPrompt, fakeCvDefault } from "@/lib/llm/prompts/cv-extract";
import { UNCLASSIFIED, pickCategory } from "@/lib/skill-category";
import { MB, saveFile } from "@/lib/files";
import { levelFromYears, skillLevelLabel, MAX_SKILL_LEVEL } from "@/lib/skill-levels";

export const CV_MAX_BYTES = 10 * MB;
export const CV_MIMES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export class ImportError extends Error {}

// ----------------------------------------------------------------------------- 1. text

export async function extractText(bytes: Buffer, mime: string): Promise<string> {
  let text = "";
  if (mime === CV_MIMES.pdf) {
    // the package entry point runs a self-test when imported directly; use the library file
    const { default: pdf } = await import("pdf-parse/lib/pdf-parse.js");
    try {
      text = (await pdf(bytes)).text;
    } catch {
      throw new ImportError("Ce PDF est illisible ou ne contient pas de texte (document scanné ?). Dépose une version texte ou un .docx.");
    }
  } else if (mime === CV_MIMES.docx) {
    const mammoth = await import("mammoth");
    try {
      text = (await mammoth.extractRawText({ buffer: bytes })).value;
    } catch {
      throw new ImportError("Ce fichier Word est illisible. Enregistre-le à nouveau au format .docx ou dépose un PDF.");
    }
  } else {
    throw new ImportError("Format non accepté : dépose un PDF ou un fichier Word (.docx).");
  }
  text = text.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").trim();
  if (text.replace(/\s/g, "").length < 80) {
    throw new ImportError("Ce PDF ne contient pas de texte lisible (document scanné ?). Dépose une version texte ou un .docx.");
  }
  return text;
}

export const detectSource = (text: string) =>
  /linkedin\.com\/in\//i.test(text) || /\bTop Skills\b|\bPrincipales compétences\b/i.test(text) ? "LINKEDIN_PDF" : "CV";

// ----------------------------------------------------------------------------- 3. skill mapping

/** Lower case, no accents, "S/4" ≈ "S/4HANA", punctuation and spaces removed. */
export function normalizeSkill(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/s\s*\/?\s*4\s*(hana)?/g, "s4hana")
    .replace(/[^a-z0-9]+/g, "");
}

/** Alias as stored in SkillAlias: lower case, accent-free, single spaces. */
export const aliasKey = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export function mapSkill(
  name: string,
  catalog: { id: string; name: string }[],
  aliases: { alias: string; skillId: string }[],
): string | null {
  const exact = catalog.find((s) => s.name === name);
  if (exact) return exact.id;
  const n = normalizeSkill(name);
  const norm = catalog.find((s) => normalizeSkill(s.name) === n);
  if (norm) return norm.id;
  const alias = aliases.find((a) => a.alias === aliasKey(name) || normalizeSkill(a.alias) === n);
  return alias?.skillId ?? null;
}

// ----------------------------------------------------------------------------- 4. level

export { levelFromYears } from "@/lib/skill-levels";

// ----------------------------------------------------------------------------- 5. proposals

export type ProposalKind = "NEW" | "CHANGED" | "UNCHANGED" | "LOWER" | "OFF_CATALOG";
export type Section = "profile" | "skills" | "experiences" | "certifications";

export type Proposal = {
  id: string;
  section: Section;
  kind: ProposalKind;
  label: string;
  current: string | null;
  proposed: string;
  detail: string | null;
  evidence: string;
  checked: boolean; // default state of the checkbox
  apply:
    | { type: "title" | "location"; value: string }
    | { type: "skill"; skillId: string; level: number }
    | { type: "offCatalogSkill"; name: string; level: number; category: string }
    | { type: "experience"; id: string | null; title: string; client: string; startDate: string | null; endDate: string | null; description: string | null }
    | { type: "certification"; name: string; issuer: string | null; year: number | null };
};

type CurrentProfile = Pick<Consultant, "title" | "location"> & {
  skills: Pick<ConsultantSkill, "skillId" | "level">[];
  experiences: { id: string; title: string; client: string; startDate: Date; endDate: Date | null }[];
  certifications: { name: string }[];
};

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim().toLowerCase().replace(/\s+/g, " ") === (b ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const ym = (d: Date | null) => (d ? d.toISOString().slice(0, 7) : null);
const fmtYm = (v: string | null) => {
  if (!v) return "…";
  const [y, m] = v.split("-");
  return m ? new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleDateString("fr-FR", { month: "short", year: "numeric", timeZone: "UTC" }) : y;
};
const period = (a: string | null, b: string | null) => `${fmtYm(a)} → ${b ? fmtYm(b) : "aujourd'hui"}`;

/** Compares what the model read with the current profile (null for a new profile). */
export function buildProposals(
  x: CvExtraction,
  current: CurrentProfile | null,
  catalog: { id: string; name: string; category?: string }[],
  aliases: { alias: string; skillId: string }[],
): Proposal[] {
  const categories = [...new Set(catalog.map((c) => c.category).filter((c): c is string => !!c))];
  const out: Proposal[] = [];
  const kindOf = (cur: string | null | undefined, next: string): ProposalKind =>
    !current || !cur ? "NEW" : same(cur, next) ? "UNCHANGED" : "CHANGED";

  for (const field of ["title", "location"] as const) {
    const v = x[field];
    if (!v?.value) continue;
    const cur = current ? current[field] : null;
    const kind = kindOf(cur, v.value);
    out.push({
      id: field, section: "profile", kind, label: field === "title" ? "Titre" : "Localisation",
      current: cur ?? null, proposed: v.value, detail: null, evidence: v.evidence,
      checked: kind !== "UNCHANGED", apply: { type: field, value: v.value },
    });
  }

  const seenSkills = new Set<string>();
  for (const s of x.skills) {
    const level = levelFromYears(s.years);
    const years = s.years !== null ? `${String(s.years).replace(".", ",")} an${s.years >= 2 ? "s" : ""} de pratique` : "Années de pratique non précisées";
    const skillId = mapSkill(s.name, catalog, aliases);
    if (!skillId) {
      const key = `off:${normalizeSkill(s.name)}`;
      const category = pickCategory(s.category, categories);
      if (seenSkills.has(key)) continue;
      seenSkills.add(key);
      out.push({
        id: `skill:${key}`, section: "skills", kind: "OFF_CATALOG", label: s.name, current: null,
        proposed: `${skillLevelLabel(level)} suggéré`,
        detail: `Absente du catalogue : un admin la crée ou la rattache${category !== UNCLASSIFIED ? ` · catégorie proposée : ${category}` : ""}`,
        evidence: s.evidence, checked: true, apply: { type: "offCatalogSkill", name: s.name, level, category },
      });
      continue;
    }
    if (seenSkills.has(skillId)) continue;
    seenSkills.add(skillId);
    const cur = current?.skills.find((cs) => cs.skillId === skillId)?.level ?? null;
    const kind: ProposalKind = cur === null ? "NEW" : cur === level ? "UNCHANGED" : level < cur ? "LOWER" : "CHANGED";
    out.push({
      id: `skill:${skillId}`, section: "skills", kind, label: catalog.find((c) => c.id === skillId)!.name,
      current: cur === null ? null : skillLevelLabel(cur), proposed: `${skillLevelLabel(level)} suggéré`,
      detail: kind === "LOWER" ? "Le CV en dit moins que la fiche : décoché par défaut" : years,
      evidence: s.evidence, checked: kind === "NEW" || kind === "CHANGED", apply: { type: "skill", skillId, level },
    });
  }

  x.experiences.forEach((e, i) => {
    const match = current?.experiences.find((c) => same(c.client, e.client) && (same(c.title, e.title) || current.experiences.filter((d) => same(d.client, e.client)).length === 1));
    const curPeriod = match ? period(ym(match.startDate), ym(match.endDate)) : null;
    const nextPeriod = period(e.startDate, e.endDate);
    const kind: ProposalKind = !match ? "NEW" : curPeriod === nextPeriod && same(match.title, e.title) ? "UNCHANGED" : "CHANGED";
    out.push({
      id: `exp:${i}`, section: "experiences", kind, label: e.client, current: curPeriod,
      proposed: kind === "NEW" ? `${e.title} · ${nextPeriod}` : nextPeriod,
      detail: kind === "CHANGED" ? (same(match!.title, e.title) ? "Dates précisées" : `Intitulé : ${e.title}`) : e.description,
      evidence: e.evidence, checked: kind !== "UNCHANGED",
      apply: { type: "experience", id: match?.id ?? null, title: e.title, client: e.client, startDate: e.startDate, endDate: e.endDate, description: e.description },
    });
  });

  x.certifications.forEach((c, i) => {
    const exists = current?.certifications.some((cc) => same(cc.name, c.name));
    out.push({
      id: `cert:${i}`, section: "certifications", kind: exists ? "UNCHANGED" : "NEW", label: c.issuer ?? "Certification",
      current: exists ? c.name : null, proposed: c.name, detail: c.year ? `Date : ${c.year}` : null, evidence: c.evidence,
      checked: !exists, apply: { type: "certification", name: c.name, issuer: c.issuer, year: c.year },
    });
  });
  return out;
}

// ----------------------------------------------------------------------------- 2. run (upload → extraction)

/** Stores the file, reads it with the LLM and records a PENDING_REVIEW import. Nothing touches the profile. */
export async function runImport(args: {
  bytes: Buffer;
  fileName: string;
  mime: string;
  consultantId: string | null;
  userId: string;
}) {
  if (args.bytes.length > CV_MAX_BYTES) throw new ImportError("Le fichier dépasse 10 Mo.");
  if (!Object.values(CV_MIMES).includes(args.mime)) throw new ImportError("Format non accepté : dépose un PDF ou un fichier Word (.docx).");
  const text = await extractText(args.bytes, args.mime);
  const started = Date.now();
  const categories = (await prisma.skill.findMany({ select: { category: true }, distinct: ["category"] })).map((c) => c.category).filter((c) => c !== UNCLASSIFIED);
  const result = await extract(CvExtraction, text, { prompt: cvPrompt(categories), promptVersion: PROMPT_VERSION, fakeDefault: fakeCvDefault });
  const file = await saveFile(args.bytes, {
    originalName: args.fileName, mime: args.mime, uploadedById: args.userId, maxBytes: CV_MAX_BYTES, allowedMimes: Object.values(CV_MIMES),
  });
  return prisma.profileImport.create({
    data: {
      consultantId: args.consultantId,
      sourceType: detectSource(text),
      fileName: args.fileName.slice(0, 200),
      fileHash: inputHash(text),
      fileId: file.id,
      extracted: result.data as unknown as Prisma.InputJsonValue,
      model: result.model,
      promptVersion: PROMPT_VERSION,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      durationMs: Date.now() - started,
      createdById: args.userId,
    },
  });
}

/** Proposals of an import, against the profile as it is now. */
export async function loadProposals(imp: { extracted: unknown; consultantId: string | null }) {
  const [catalog, aliases, current] = await Promise.all([
    prisma.skill.findMany({ select: { id: true, name: true, category: true } }),
    prisma.skillAlias.findMany({ select: { alias: true, skillId: true } }),
    imp.consultantId
      ? prisma.consultant.findUnique({
          where: { id: imp.consultantId },
          include: { skills: true, experiences: true, certifications: { select: { name: true } } },
        })
      : null,
  ]);
  const x = CvExtraction.parse(imp.extracted);
  return { extraction: x, proposals: buildProposals(x, current, catalog, aliases) };
}

const ymDate = (v: string | null) => {
  if (!v) return null;
  const [y, m] = v.split("-").map(Number);
  return Number.isFinite(y) ? new Date(Date.UTC(y, (m || 1) - 1, 1)) : null;
};

/**
 * Writes the accepted proposals in one transaction (WO-002 §5.6). Skill levels can be adjusted by the
 * reviewer (`levels`). Off-catalogue skills become catalogue skills only for an ADMIN; otherwise they
 * are kept as pending proposals on the profile.
 */
export async function applyImport(args: {
  importId: string;
  consultantId: string; // the profile to write (created beforehand for a new profile)
  acceptedIds: string[];
  levels: Record<string, number>;
  userId: string;
  isAdmin: boolean;
}) {
  const imp = await prisma.profileImport.findUnique({ where: { id: args.importId } });
  if (!imp || imp.status !== "PENDING_REVIEW") throw new ImportError("Cet import a déjà été traité.");
  const { proposals } = await loadProposals({ ...imp, consultantId: imp.consultantId ?? args.consultantId });
  const accepted = proposals.filter((p) => args.acceptedIds.includes(p.id) && p.kind !== "UNCHANGED");
  const level = (p: Proposal, fallback: number) => {
    const v = Math.round(Number(args.levels[p.id]));
    return v >= 1 && v <= MAX_SKILL_LEVEL ? v : fallback;
  };

  await prisma.$transaction(async (tx) => {
    const cid = args.consultantId;
    for (const p of accepted) {
      const a = p.apply;
      if (a.type === "title") await tx.consultant.update({ where: { id: cid }, data: { title: a.value } });
      else if (a.type === "location") await tx.consultant.update({ where: { id: cid }, data: { location: a.value } });
      else if (a.type === "skill") {
        const lv = level(p, a.level);
        await tx.consultantSkill.upsert({
          where: { consultantId_skillId: { consultantId: cid, skillId: a.skillId } },
          create: { consultantId: cid, skillId: a.skillId, level: lv },
          update: { level: lv },
        });
      } else if (a.type === "offCatalogSkill") {
        const lv = level(p, a.level);
        if (args.isAdmin) {
          const skill =
            (await tx.skill.findFirst({ where: { name: { equals: a.name, mode: "insensitive" } } })) ??
            (await tx.skill.create({ data: { name: a.name, category: a.category ?? UNCLASSIFIED } }));
          await tx.consultantSkill.upsert({
            where: { consultantId_skillId: { consultantId: cid, skillId: skill.id } },
            create: { consultantId: cid, skillId: skill.id, level: lv },
            update: { level: lv },
          });
        } else {
          await tx.skillProposal.create({
            data: { consultantId: cid, importId: imp.id, name: a.name, suggestedLevel: lv, evidence: p.evidence.slice(0, 500) },
          });
        }
      } else if (a.type === "experience") {
        const start = ymDate(a.startDate) ?? new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1));
        const end = ymDate(a.endDate);
        const data = { title: a.title, client: a.client, startDate: start, endDate: end && end >= start ? end : null };
        if (a.id) await tx.experience.update({ where: { id: a.id }, data });
        else await tx.experience.create({ data: { ...data, consultantId: cid, description: a.description } });
      } else if (a.type === "certification") {
        await tx.certification.create({
          data: { consultantId: cid, name: a.name, issuer: a.issuer, obtainedAt: a.year ? new Date(Date.UTC(a.year, 0, 1)) : null },
        });
      }
    }
    await tx.profileImport.update({
      where: { id: imp.id },
      data: { status: "APPLIED", appliedAt: new Date(), consultantId: cid },
    });
    if (imp.fileId) {
      await tx.storedFile.update({ where: { id: imp.fileId }, data: { deleteAfter: new Date(Date.now() + 30 * 86_400_000) } });
    }
    await audit(args.userId, "profile.import_apply", { type: "Consultant", id: cid }, {
      importId: imp.id, accepted: accepted.length, proposed: proposals.filter((p) => p.kind !== "UNCHANGED").length,
    }, tx);
  });
  return accepted.length;
}

export async function discardImport(importId: string, userId: string) {
  const imp = await prisma.profileImport.findUnique({ where: { id: importId } });
  if (!imp || imp.status !== "PENDING_REVIEW") return;
  await prisma.$transaction(async (tx) => {
    await tx.profileImport.update({ where: { id: imp.id }, data: { status: "DISCARDED" } });
    if (imp.fileId) await tx.storedFile.update({ where: { id: imp.fileId }, data: { deleteAfter: new Date(Date.now() + 30 * 86_400_000) } });
    if (imp.consultantId) await audit(userId, "profile.import_discard", { type: "Consultant", id: imp.consultantId }, { importId: imp.id }, tx);
  });
}
