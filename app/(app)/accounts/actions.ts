"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { AccountStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { withError } from "@/lib/forms";
import { ACCOUNT_STATUSES, isIn } from "@/lib/crm";

const EDITORS = ["ADMIN", "COMMERCIAL", "MANAGER"] as const;
const opt = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim() || null;

type AccountInput = {
  name: string;
  status: AccountStatus;
  sector: string | null;
  siren: string | null;
  website: string | null;
  city: string | null;
  notes: string | null;
  ownerId: string | null;
};

/** Lit et valide le formulaire de compte ; renvoie un message d'erreur ou les données. */
async function readAccount(fd: FormData, currentId?: string): Promise<string | AccountInput> {
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ");
  const status = String(fd.get("status") ?? "PROSPECT");
  const siren = (opt(fd, "siren") ?? "").replace(/\s/g, "") || null;
  const ownerId = opt(fd, "ownerId");

  if (!name) return "Le nom du compte est obligatoire.";
  if (!isIn(ACCOUNT_STATUSES, status)) return "Statut inconnu.";
  if (siren && !/^\d{9}$/.test(siren)) return "Le SIREN doit comporter 9 chiffres.";
  const dup = await prisma.account.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(currentId ? { id: { not: currentId } } : {}) },
  });
  if (dup) return `Un compte « ${dup.name} » existe déjà.`;
  if (siren) {
    const s = await prisma.account.findFirst({ where: { siren, ...(currentId ? { id: { not: currentId } } : {}) } });
    if (s) return `Le SIREN ${siren} est déjà utilisé par « ${s.name} ».`;
  }
  if (ownerId && !(await prisma.user.findFirst({ where: { id: ownerId, active: true } }))) {
    return "Choisissez un responsable actif.";
  }
  return { name, status, siren, ownerId, sector: opt(fd, "sector"), website: opt(fd, "website"), city: opt(fd, "city"), notes: opt(fd, "notes") };
}

export async function createAccountAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const data = await readAccount(fd);
  if (typeof data === "string") redirect(withError("/accounts/new", data));
  const account = await prisma.$transaction(async (tx) => {
    const a = await tx.account.create({ data });
    await audit(user.id, "account.create", { type: "Account", id: a.id }, { name: a.name, status: a.status }, tx);
    return a;
  });
  // retour vers le formulaire d'origine (ex. nouvelle opportunité) avec le compte présélectionné
  const next = String(fd.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") ? `${next}${next.includes("?") ? "&" : "?"}account=${account.id}` : `/accounts/${account.id}`);
}

export async function updateAccountAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const id = String(fd.get("accountId") ?? "");
  const before = await prisma.account.findUnique({ where: { id } });
  if (!before) redirect("/accounts");
  const data = await readAccount(fd, id);
  if (typeof data === "string") redirect(withError(`/accounts/${id}`, data));

  const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const k of ["name", "sector", "siren", "website", "city", "ownerId"] as const) {
    if ((before[k] ?? null) !== (data[k] ?? null)) changes[k] = { from: before[k] ?? null, to: data[k] ?? null };
  }
  await prisma.$transaction(async (tx) => {
    await tx.account.update({ where: { id }, data });
    if (Object.keys(changes).length) await audit(user.id, "account.update", { type: "Account", id }, changes, tx);
    if (before.status !== data.status) {
      await audit(user.id, "account.status", { type: "Account", id }, { from: before.status, to: data.status }, tx);
    }
  });
  revalidatePath(`/accounts/${id}`);
  redirect(`/accounts/${id}`);
}

export async function addContactAction(fd: FormData) {
  await requireRole(...EDITORS);
  const accountId = String(fd.get("accountId") ?? "");
  const fail = (m: string): never => redirect(withError(`/accounts/${accountId}`, m));
  const firstName = String(fd.get("firstName") ?? "").trim();
  const lastName = String(fd.get("lastName") ?? "").trim();
  const email = (opt(fd, "email") ?? "").toLowerCase() || null;
  if (!(await prisma.account.findUnique({ where: { id: accountId } }))) redirect("/accounts");
  if (!lastName) return fail("Le nom du contact est obligatoire.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("L'email du contact n'est pas valide.");
  await prisma.contact.create({
    data: { accountId, firstName, lastName, email, jobTitle: opt(fd, "jobTitle"), phone: opt(fd, "phone"), notes: opt(fd, "notes") },
  });
  revalidatePath(`/accounts/${accountId}`);
  redirect(`/accounts/${accountId}`);
}

export async function updateContactAction(fd: FormData) {
  await requireRole(...EDITORS);
  const id = String(fd.get("contactId") ?? "");
  const fail = (m: string): never => redirect(withError(`/contacts/${id}`, m));
  const contact = await prisma.contact.findUnique({ where: { id } });
  if (!contact) redirect("/accounts");
  const firstName = String(fd.get("firstName") ?? "").trim();
  const lastName = String(fd.get("lastName") ?? "").trim();
  const email = (opt(fd, "email") ?? "").toLowerCase() || null;
  if (!lastName) return fail("Le nom du contact est obligatoire.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("L'email du contact n'est pas valide.");
  await prisma.contact.update({
    where: { id },
    data: {
      firstName,
      lastName,
      email,
      jobTitle: opt(fd, "jobTitle"),
      phone: opt(fd, "phone"),
      notes: opt(fd, "notes"),
      active: fd.get("active") === "on",
    },
  });
  revalidatePath(`/accounts/${contact.accountId}`);
  redirect(`/contacts/${id}?saved=1`);
}
