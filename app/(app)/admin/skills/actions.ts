"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { CatalogError, addAlias, deleteSkill, mergeSkills, removeAlias, updateSkill } from "@/lib/skill-catalog";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

async function run(fd: FormData, fn: (userId: string) => Promise<string>) {
  const user = await requireRole("ADMIN");
  let target: string;
  try {
    target = `/admin/skills?saved=${encodeURIComponent(await fn(user.id))}`;
  } catch (e) {
    if (!(e instanceof CatalogError)) throw e;
    target = `/admin/skills?error=${encodeURIComponent(e.message)}`;
  }
  const anchor = s(fd, "anchor");
  revalidatePath("/admin/skills");
  redirect(target + (anchor ? `#${anchor}` : ""));
}

export async function updateSkillAction(fd: FormData) {
  await run(fd, async (uid) => {
    await updateSkill(uid, s(fd, "id"), { name: s(fd, "name"), category: s(fd, "category") });
    return `« ${s(fd, "name")} » enregistrée.`;
  });
}

export async function addAliasAction(fd: FormData) {
  await run(fd, async (uid) => {
    await addAlias(uid, s(fd, "id"), s(fd, "alias"));
    return `Synonyme « ${s(fd, "alias")} » ajouté.`;
  });
}

export async function removeAliasAction(fd: FormData) {
  await run(fd, async (uid) => {
    await removeAlias(uid, s(fd, "aliasId"));
    return "Synonyme retiré.";
  });
}

export async function mergeSkillAction(fd: FormData) {
  await run(fd, async (uid) => {
    const r = await mergeSkills(uid, s(fd, "id"), s(fd, "targetId"));
    return `Compétences fusionnées (${r.consultants} profil(s), ${r.opportunities} opportunité(s) reportés).`;
  });
}

export async function deleteSkillAction(fd: FormData) {
  await run(fd, async (uid) => {
    await deleteSkill(uid, s(fd, "id"));
    return "Compétence supprimée.";
  });
}
