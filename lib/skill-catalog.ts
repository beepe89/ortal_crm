// Skill catalogue maintenance (admin): rename, recategorise, aliases, merge, delete.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { aliasKey, normalizeSkill } from "@/lib/profile-import";
import { UNCLASSIFIED } from "@/lib/skill-category";

export { UNCLASSIFIED, pickCategory } from "@/lib/skill-category";

export class CatalogError extends Error {}

type Tx = Prisma.TransactionClient;

/** Distinct categories in use, sorted, "À classer" first (it needs attention). */
export async function skillCategories(db: Tx | typeof prisma = prisma): Promise<string[]> {
  const rows = await db.skill.findMany({ select: { category: true }, distinct: ["category"] });
  return rows
    .map((r) => r.category)
    .sort((a, b) => (a === UNCLASSIFIED ? -1 : b === UNCLASSIFIED ? 1 : a.localeCompare(b, "fr")));
}

async function assertNameFree(tx: Tx, name: string, exceptId?: string) {
  const n = normalizeSkill(name);
  const all = await tx.skill.findMany({ select: { id: true, name: true } });
  const clash = all.find((s) => s.id !== exceptId && normalizeSkill(s.name) === n);
  if (clash) throw new CatalogError(`« ${clash.name} » existe déjà : fusionne plutôt les deux compétences.`);
}

export async function updateSkill(actorId: string, id: string, data: { name: string; category: string }) {
  const name = data.name.trim();
  const category = data.category.trim();
  if (!name) throw new CatalogError("Le nom est obligatoire.");
  if (!category) throw new CatalogError("La catégorie est obligatoire.");
  await prisma.$transaction(async (tx) => {
    const before = await tx.skill.findUnique({ where: { id } });
    if (!before) throw new CatalogError("Compétence introuvable.");
    if (name !== before.name) {
      await assertNameFree(tx, name, id);
      // keep the old name as an alias so imports still recognise it
      const key = aliasKey(before.name);
      if (!(await tx.skillAlias.findUnique({ where: { alias: key } }))) await tx.skillAlias.create({ data: { alias: key, skillId: id } });
    }
    await tx.skill.update({ where: { id }, data: { name, category } });
    await audit(actorId, "skill.update", { type: "Skill", id }, { name: { from: before.name, to: name }, category: { from: before.category, to: category } }, tx);
  });
}

export async function addAlias(actorId: string, skillId: string, alias: string) {
  const key = aliasKey(alias);
  if (!key) throw new CatalogError("Le synonyme est vide.");
  await prisma.$transaction(async (tx) => {
    const existing = await tx.skillAlias.findUnique({ where: { alias: key }, include: { skill: true } });
    if (existing) throw new CatalogError(`« ${alias} » est déjà un synonyme de ${existing.skill.name}.`);
    const named = (await tx.skill.findMany({ select: { id: true, name: true } })).find((s) => s.id !== skillId && normalizeSkill(s.name) === normalizeSkill(alias));
    if (named) throw new CatalogError(`« ${named.name} » est une compétence du catalogue : fusionne-la plutôt.`);
    await tx.skillAlias.create({ data: { alias: key, skillId } });
    await audit(actorId, "skill.alias_add", { type: "Skill", id: skillId }, { alias: key }, tx);
  });
}

export async function removeAlias(actorId: string, aliasId: string) {
  const a = await prisma.skillAlias.delete({ where: { id: aliasId } });
  await audit(actorId, "skill.alias_remove", { type: "Skill", id: a.skillId }, { alias: a.alias });
}

/**
 * Merges `sourceId` into `targetId`: consultants and opportunities keep the higher level (and the higher
 * headcount), the source's name and aliases become aliases of the target, then the source is deleted.
 */
export async function mergeSkills(actorId: string | null, sourceId: string, targetId: string) {
  if (sourceId === targetId) throw new CatalogError("Choisis une autre compétence que celle à fusionner.");
  return prisma.$transaction(async (tx) => {
    const [source, target] = await Promise.all([
      tx.skill.findUnique({ where: { id: sourceId }, include: { consultants: true, opportunities: true, aliases: true } }),
      tx.skill.findUnique({ where: { id: targetId } }),
    ]);
    if (!source || !target) throw new CatalogError("Compétence introuvable.");

    for (const cs of source.consultants) {
      const cur = await tx.consultantSkill.findUnique({ where: { consultantId_skillId: { consultantId: cs.consultantId, skillId: targetId } } });
      if (cur) {
        if (cs.level > cur.level) await tx.consultantSkill.update({ where: { consultantId_skillId: { consultantId: cs.consultantId, skillId: targetId } }, data: { level: cs.level } });
      } else {
        await tx.consultantSkill.create({ data: { consultantId: cs.consultantId, skillId: targetId, level: cs.level } });
      }
    }
    for (const os of source.opportunities) {
      const cur = await tx.opportunitySkill.findUnique({ where: { opportunityId_skillId: { opportunityId: os.opportunityId, skillId: targetId } } });
      if (cur) {
        await tx.opportunitySkill.update({
          where: { opportunityId_skillId: { opportunityId: os.opportunityId, skillId: targetId } },
          data: { levelRequired: Math.max(cur.levelRequired, os.levelRequired), headcount: Math.max(cur.headcount, os.headcount) },
        });
      } else {
        await tx.opportunitySkill.create({ data: { opportunityId: os.opportunityId, skillId: targetId, levelRequired: os.levelRequired, headcount: os.headcount } });
      }
    }
    await tx.skillAlias.updateMany({ where: { skillId: sourceId }, data: { skillId: targetId } });
    const key = aliasKey(source.name);
    if (!(await tx.skillAlias.findUnique({ where: { alias: key } }))) await tx.skillAlias.create({ data: { alias: key, skillId: targetId } });
    await tx.skill.delete({ where: { id: sourceId } }); // ConsultantSkill / OpportunitySkill rows cascade
    await audit(actorId, "skill.merge", { type: "Skill", id: targetId }, { merged: source.name, into: target.name, consultants: source.consultants.length, opportunities: source.opportunities.length }, tx);
    return { consultants: source.consultants.length, opportunities: source.opportunities.length };
  });
}

/** Deletes a skill nobody uses. */
export async function deleteSkill(actorId: string, id: string) {
  await prisma.$transaction(async (tx) => {
    const s = await tx.skill.findUnique({ where: { id }, include: { _count: { select: { consultants: true, opportunities: true } } } });
    if (!s) throw new CatalogError("Compétence introuvable.");
    if (s._count.consultants || s._count.opportunities) throw new CatalogError(`« ${s.name} » est utilisée : fusionne-la plutôt dans une autre compétence.`);
    await tx.skill.delete({ where: { id } });
    await audit(actorId, "skill.delete", { type: "Skill", id }, { name: s.name }, tx);
  });
}
