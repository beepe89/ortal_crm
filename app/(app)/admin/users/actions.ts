"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { generateTempPassword, hashPassword, requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isEmail, isLastActiveAdmin, isRole, isSeniority, normalizeEmail } from "@/lib/users";

export type FormState =
  | null
  | { ok: false; error: string }
  | { ok: true; message: string; password?: string; userId?: string };

const err = (error: string): FormState => ({ ok: false, error });

// ---------- Création ----------
export async function createUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireRole("ADMIN");
  const name = String(fd.get("name") ?? "").trim();
  const email = normalizeEmail(fd.get("email"));
  const role = String(fd.get("role") ?? "");
  const withProfile = fd.get("withProfile") === "on";
  const title = String(fd.get("title") ?? "").trim();
  const seniority = String(fd.get("seniority") ?? "CONFIRMED");

  if (!name) return err("Le nom est obligatoire.");
  if (!isEmail(email)) return err("L'adresse email n'est pas valide.");
  if (!isRole(role)) return err("Rôle inconnu.");
  if (withProfile && !title) return err("Le poste est obligatoire pour créer le profil consultant.");
  if (withProfile && !isSeniority(seniority)) return err("Séniorité inconnue.");
  if (await prisma.user.findUnique({ where: { email } })) return err(`Un compte existe déjà avec l'adresse ${email}.`);

  const password = generateTempPassword();
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: { name, email, role, passwordHash: hashPassword(password), mustChangePassword: true },
    });
    await audit(admin.id, "user.create", { type: "User", id: u.id }, { email, role }, tx);
    if (withProfile && isSeniority(seniority)) {
      const c = await tx.consultant.create({ data: { userId: u.id, title, seniority } });
      await audit(admin.id, "consultant.create", { type: "User", id: u.id }, { consultantId: c.id, title }, tx);
    }
    return u;
  });
  revalidatePath("/admin/users");
  return { ok: true, message: `Compte créé pour ${user.name}.`, password, userId: user.id };
}

// ---------- Modification ----------
export async function updateUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireRole("ADMIN");
  const id = String(fd.get("userId") ?? "");
  const name = String(fd.get("name") ?? "").trim();
  const email = normalizeEmail(fd.get("email"));
  const role = String(fd.get("role") ?? "");

  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) return err("Compte introuvable.");
  if (!name) return err("Le nom est obligatoire.");
  if (!isEmail(email)) return err("L'adresse email n'est pas valide.");
  if (!isRole(role)) return err("Rôle inconnu.");
  if (email !== user.email && (await prisma.user.findUnique({ where: { email } }))) {
    return err(`Un compte existe déjà avec l'adresse ${email}.`);
  }
  if (user.role === "ADMIN" && role !== "ADMIN") {
    if (user.id === admin.id) return err("Vous ne pouvez pas retirer vos propres droits d'administrateur.");
    if (await isLastActiveAdmin(user.id)) return err("C'est le dernier administrateur actif : nommez-en un autre d'abord.");
  }

  const changes: Record<string, { from: string; to: string }> = {};
  if (name !== user.name) changes.name = { from: user.name, to: name };
  if (email !== user.email) changes.email = { from: user.email, to: email };
  if (Object.keys(changes).length === 0 && role === user.role) return { ok: true, message: "Aucune modification." };

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { name, email, role } });
    if (Object.keys(changes).length) await audit(admin.id, "user.update", { type: "User", id }, changes, tx);
    if (role !== user.role) await audit(admin.id, "user.role", { type: "User", id }, { from: user.role, to: role }, tx);
  });
  revalidatePath(`/admin/users/${id}`);
  revalidatePath("/admin/users");
  return { ok: true, message: "Modifications enregistrées." };
}

// ---------- Mot de passe ----------
export async function resetPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireRole("ADMIN");
  const id = String(fd.get("userId") ?? "");
  if (id === admin.id) return err("Pour votre propre compte, utilisez « Changer mon mot de passe ».");
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) return err("Compte introuvable.");

  const password = generateTempPassword();
  await prisma.$transaction(async (tx) => {
    // sessionVersion++ : l'utilisateur est déconnecté partout
    await tx.user.update({
      where: { id },
      data: { passwordHash: hashPassword(password), mustChangePassword: true, sessionVersion: { increment: 1 } },
    });
    await audit(admin.id, "user.password_reset", { type: "User", id }, undefined, tx);
  });
  revalidatePath(`/admin/users/${id}`);
  return { ok: true, message: `Nouveau mot de passe temporaire pour ${user.name}.`, password };
}

// ---------- Activation ----------
export async function setActiveAction(fd: FormData) {
  const admin = await requireRole("ADMIN");
  const id = String(fd.get("userId") ?? "");
  const active = fd.get("active") === "true";
  const back = (error?: string) =>
    redirect(`/admin/users/${id}${error ? `?error=${encodeURIComponent(error)}` : ""}`);

  const user = await prisma.user.findUnique({ where: { id }, include: { consultant: true } });
  if (!user) redirect("/admin/users");
  if (user.active === active) back();
  if (!active) {
    if (id === admin.id) back("Vous ne pouvez pas désactiver votre propre compte.");
    if (user.role === "ADMIN" && (await isLastActiveAdmin(id))) back("C'est le dernier administrateur actif : nommez-en un autre d'abord.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id },
      // désactiver = sessions révoquées
      data: active ? { active } : { active, sessionVersion: { increment: 1 } },
    });
    // le profil consultant suit le compte : un compte désactivé n'est plus proposé au staffing ni au matching
    if (user.consultant) await tx.consultant.update({ where: { id: user.consultant.id }, data: { active } });
    await audit(admin.id, active ? "user.reactivate" : "user.deactivate", { type: "User", id }, undefined, tx);
  });
  revalidatePath("/admin/users");
  back();
}

// ---------- Profil consultant ----------
export async function createProfileAction(fd: FormData) {
  const admin = await requireRole("ADMIN");
  const id = String(fd.get("userId") ?? "");
  const title = String(fd.get("title") ?? "").trim();
  const seniority = String(fd.get("seniority") ?? "");
  const back = (error?: string) =>
    redirect(`/admin/users/${id}${error ? `?error=${encodeURIComponent(error)}` : ""}`);

  const user = await prisma.user.findUnique({ where: { id }, include: { consultant: true } });
  if (!user) redirect("/admin/users");
  if (user.consultant) back("Ce compte a déjà un profil consultant.");
  if (!title) back("Le poste est obligatoire.");
  if (!isSeniority(seniority)) back("Séniorité inconnue.");

  await prisma.$transaction(async (tx) => {
    const c = await tx.consultant.create({
      data: { userId: id, title, seniority: seniority as never, active: user.active },
    });
    await audit(admin.id, "consultant.create", { type: "User", id }, { consultantId: c.id, title }, tx);
  });
  back();
}
