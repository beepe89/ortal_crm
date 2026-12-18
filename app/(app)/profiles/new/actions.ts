"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hashPassword, MIN_PASSWORD_LENGTH, requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { numField, withError } from "@/lib/forms";
import { isEmail, isRole, isSeniority, normalizeEmail } from "@/lib/users";
import { parseSkillLevel } from "@/lib/skill-levels";

export async function createConsultantAction(formData: FormData) {
  const actor = await requireRole("ADMIN", "MANAGER");
  const fail = (msg: string): never => redirect(withError("/profiles/new", msg));

  const name = String(formData.get("name") ?? "").trim();
  const email = normalizeEmail(formData.get("email"));
  const password = String(formData.get("password") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const seniority = String(formData.get("seniority") ?? "");
  const targetRate = numField(formData, "targetRate", 0.01);
  // Seul un admin peut attribuer un rôle autre que consultant.
  const requestedRole = String(formData.get("role") ?? "CONSULTANT");
  const role = actor.role === "ADMIN" ? requestedRole : "CONSULTANT";

  if (!name || !title) return fail("Le nom et le poste sont obligatoires.");
  if (!isEmail(email)) return fail("L'adresse email n'est pas valide.");
  if (password.length < MIN_PASSWORD_LENGTH) return fail(`Le mot de passe initial doit faire au moins ${MIN_PASSWORD_LENGTH} caractères.`);
  if (!isRole(role)) return fail("Rôle inconnu.");
  if (!isSeniority(seniority)) return fail("Séniorité inconnue.");
  if (targetRate === undefined) return fail("Le TJM de référence doit être un montant positif.");
  if (await prisma.user.findUnique({ where: { email } })) return fail(`Un compte existe déjà avec l'adresse ${email}.`);

  const skills = await prisma.skill.findMany();
  const consultantSkills = skills
    .filter((s) => formData.get(`skill-${s.id}`) === "on")
    .map((s) => ({
      skillId: s.id,
      level: parseSkillLevel(formData.get(`level-${s.id}`)),
    }));

  const consultant = await prisma.$transaction(async (tx) => {
    const c = await tx.consultant.create({
      data: {
        title,
        seniority,
        location: String(formData.get("location") ?? "") || null,
        phone: String(formData.get("phone") ?? "") || null,
        targetRate,
        skills: { create: consultantSkills },
        user: {
          // mot de passe choisi par un tiers : à changer à la première connexion
          create: { name, email, passwordHash: hashPassword(password), role, mustChangePassword: true },
        },
      },
    });
    await audit(actor.id, "user.create", { type: "User", id: c.userId }, { email, role, via: "profil consultant" }, tx);
    await audit(actor.id, "consultant.create", { type: "User", id: c.userId }, { consultantId: c.id, title }, tx);
    return c;
  });

  redirect(`/profiles/${consultant.id}`);
}
