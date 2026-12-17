"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import {
  clearLoginFailures,
  createSession,
  loginBlocked,
  recordLoginFailure,
  verifyPassword,
} from "@/lib/auth";

const fail: (msg: string) => never = (msg) => redirect(`/login?error=${encodeURIComponent(msg)}`);

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const h = await headers();
  const ip = (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "local").trim();
  const emailKey = `email:${email}`;
  const ipKey = `ip:${ip}`;

  if (loginBlocked(emailKey) || loginBlocked(ipKey, 30)) {
    return fail("Trop de tentatives. Réessayez dans 15 minutes.");
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    recordLoginFailure(emailKey);
    recordLoginFailure(ipKey);
    return fail("Identifiants incorrects");
  }
  if (!user.active) {
    return fail("Ce compte est désactivé. Contactez un administrateur.");
  }

  clearLoginFailures(emailKey);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession(user);
  redirect(user.mustChangePassword ? "/account/password" : "/dashboard");
}
