import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import type { Role, User } from "@prisma/client";

const SESSION_COOKIE = "ortal_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 jours

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    throw new Error("SESSION_SECRET manquant ou trop court (>= 16 caractères)");
  }
  return s;
}

export function hashPassword(password: string): string {
  // sel aléatoire par mot de passe (verifyPassword relit le sel stocké : les anciens hashes restent valides)
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

/** Mot de passe temporaire lisible (sans caractères ambigus), donné une seule fois par un admin. */
export function generateTempPassword(length = 14): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(length);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export const MIN_PASSWORD_LENGTH = 10;

// Le cookie porte userId, sessionVersion et expiration, signés HMAC. Incrémenter
// User.sessionVersion (mot de passe changé, compte désactivé) révoque toutes les sessions.
export async function createSession(user: Pick<User, "id" | "sessionVersion">): Promise<void> {
  const payload = `${user.id}.${user.sessionVersion}.${Date.now() + SESSION_TTL_MS}`;
  const value = `${Buffer.from(payload).toString("base64url")}.${sign(payload)}`;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    // COOKIE_SECURE=false si l'app est servie en HTTP simple (sans reverse proxy HTTPS)
    secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

// cache() : une seule lecture du compte par requête, même si layout et page l'appellent tous deux.
export const getSessionUser = cache(async (): Promise<User | null> => {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const [b64, sig] = raw.split(".");
  if (!b64 || !sig) return null;
  const payload = Buffer.from(b64, "base64url").toString();
  const expected = sign(payload);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  const [userId, version, exp] = payload.split(".");
  if (!userId || !exp || Number(exp) < Date.now()) return null;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.active || String(user.sessionVersion) !== version) return null;
  return user;
});

/** Utilisateur connecté, mot de passe à jour. Redirige sinon. */
export async function requireUser(): Promise<User> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/account/password");
  return user;
}

/** Pages of the staff (ADMIN, MANAGER, COMMERCIAL): a consultant only has their dashboard, activity and own profile (F3 confidentiality). */
export async function requireStaff(): Promise<User> {
  return requireRole("ADMIN", "MANAGER", "COMMERCIAL");
}

export async function requireRole(...roles: Role[]): Promise<User> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect("/dashboard");
  return user;
}

// --- Limitation des tentatives de connexion (mémoire du process : une seule instance) ---
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;
const loginFailures = new Map<string, number[]>();

export function loginBlocked(key: string, max = LOGIN_MAX_FAILURES): boolean {
  const now = Date.now();
  const recent = (loginFailures.get(key) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
  loginFailures.set(key, recent);
  return recent.length >= max;
}

export function recordLoginFailure(key: string): void {
  const list = loginFailures.get(key) ?? [];
  list.push(Date.now());
  loginFailures.set(key, list);
}

export function clearLoginFailures(key: string): void {
  loginFailures.delete(key);
}
