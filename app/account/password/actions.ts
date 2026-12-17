"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import {
  createSession,
  getSessionUser,
  hashPassword,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from "@/lib/auth";
import { audit } from "@/lib/audit";

const fail: (msg: string) => never = (msg) => redirect(`/account/password?error=${encodeURIComponent(msg)}`);

export async function changePasswordAction(formData: FormData) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (!verifyPassword(current, user.passwordHash)) fail("Le mot de passe actuel est incorrect.");
  if (next.length < MIN_PASSWORD_LENGTH) fail(`Le nouveau mot de passe doit faire au moins ${MIN_PASSWORD_LENGTH} caractères.`);
  if (next !== confirm) fail("Les deux saisies du nouveau mot de passe ne correspondent pas.");
  if (next === current) fail("Le nouveau mot de passe doit être différent de l'actuel.");

  // Nouvelle version de session : les autres appareils sont déconnectés, celui-ci reçoit un nouveau cookie.
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: hashPassword(next), mustChangePassword: false, sessionVersion: { increment: 1 } },
    });
    await audit(user.id, "user.password_change", { type: "User", id: user.id }, undefined, tx);
    return u;
  });
  await createSession(updated);
  redirect("/dashboard?notice=password");
}
