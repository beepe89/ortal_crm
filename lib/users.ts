import "server-only";
import type { Role, Seniority } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrateur",
  COMMERCIAL: "Commercial",
  MANAGER: "Manager",
  CONSULTANT: "Consultant",
};
export const ROLES = Object.keys(ROLE_LABELS) as Role[];

export const SENIORITY_LABELS: Record<Seniority, string> = {
  JUNIOR: "Junior",
  CONFIRMED: "Confirmé",
  SENIOR: "Senior",
  MANAGER: "Manager",
  PARTNER: "Associé",
};
export const SENIORITIES = Object.keys(SENIORITY_LABELS) as Seniority[];

export const isRole = (v: string): v is Role => (ROLES as string[]).includes(v);
export const isSeniority = (v: string): v is Seniority => (SENIORITIES as string[]).includes(v);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalizeEmail = (v: unknown) => String(v ?? "").trim().toLowerCase();
export const isEmail = (v: string) => EMAIL_RE.test(v) && v.length <= 254;

/** Vrai si `userId` est le dernier administrateur actif : il ne peut être ni rétrogradé ni désactivé. */
export async function isLastActiveAdmin(userId: string): Promise<boolean> {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true } });
  return admins.length === 1 && admins[0].id === userId;
}
