"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";

const CONTRACTS = ["CDI", "CDD", "Mission / freelance"];
const fail = (error: string, id?: string): never => redirect(`/signals/queries?${new URLSearchParams({ error, ...(id ? { edit: id } : {}) })}`);

function parse(fd: FormData) {
  const label = String(fd.get("label") ?? "").trim();
  const keywords = String(fd.get("keywords") ?? "").trim();
  const location = String(fd.get("location") ?? "").trim() || null;
  const contractTypes = fd.getAll("contractTypes").map(String).filter((c) => CONTRACTS.includes(c));
  const active = fd.get("active") === "on";
  return { label, keywords, location, contractTypes, active };
}

export async function saveWatchQueryAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const id = String(fd.get("id") ?? "") || undefined;
  const data = parse(fd);
  if (!data.label) fail("Donne un nom à la requête.", id);
  if (data.keywords.length < 3) fail("Indique au moins un mot-clé (3 caractères).", id);
  if (!/\bSAP\b|S\/4/i.test(data.keywords)) fail("Les mots-clés doivent contenir SAP : seules les offres SAP sont analysées.", id);
  if (id) {
    const before = await prisma.watchQuery.findUnique({ where: { id } });
    if (!before) fail("Requête introuvable.");
    await prisma.watchQuery.update({ where: { id }, data });
    await audit(user.id, "watch_query.update", { type: "WatchQuery", id }, { before: { label: before!.label, keywords: before!.keywords, active: before!.active }, after: { label: data.label, keywords: data.keywords, active: data.active } });
  } else {
    const q = await prisma.watchQuery.create({ data });
    await audit(user.id, "watch_query.create", { type: "WatchQuery", id: q.id }, { label: q.label, keywords: q.keywords });
  }
  revalidatePath("/signals/queries");
  redirect("/signals/queries?saved=1");
}

export async function deleteWatchQueryAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const id = String(fd.get("id") ?? "");
  const q = await prisma.watchQuery.findUnique({ where: { id } });
  if (!q) fail("Requête introuvable.");
  await prisma.watchQuery.delete({ where: { id } });
  await audit(user.id, "watch_query.delete", { type: "WatchQuery", id }, { label: q!.label, keywords: q!.keywords });
  revalidatePath("/signals/queries");
  redirect("/signals/queries?deleted=1");
}
