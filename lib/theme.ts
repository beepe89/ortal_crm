// Themes (WO-012): « claude » (default) and « not_claude ». The server sets <html data-theme> so the page never
// flashes the wrong theme: the signed-in user's choice, else the « theme » cookie (login page), else the app default.
import { cookies } from "next/headers";
import type { Theme } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";

export type ThemeId = "claude" | "not_claude";
export const THEMES: { id: ThemeId; label: string; db: Theme }[] = [
  { id: "claude", label: "Claude", db: "CLAUDE" },
  { id: "not_claude", label: "not_claude", db: "NOT_CLAUDE" },
];
export const THEME_COOKIE = "theme";
export const isThemeId = (v: unknown): v is ThemeId => v === "claude" || v === "not_claude";
export const toThemeId = (t: Theme | null | undefined): ThemeId | null => (t === "NOT_CLAUDE" ? "not_claude" : t === "CLAUDE" ? "claude" : null);
export const toDbTheme = (t: ThemeId): Theme => (t === "not_claude" ? "NOT_CLAUDE" : "CLAUDE");

/** App default: the ADMIN's setting, else APP_DEFAULT_THEME, else claude. */
export async function appDefaultTheme(): Promise<ThemeId> {
  try {
    const s = await prisma.appSetting.findUnique({ where: { key: "defaultTheme" } });
    if (isThemeId(s?.value)) return s.value;
  } catch {
    // before the migration ran: fall back to the environment
  }
  const env = process.env.APP_DEFAULT_THEME;
  return isThemeId(env) ? env : "claude";
}

export async function resolveTheme(): Promise<ThemeId> {
  const user = await getSessionUser().catch(() => null);
  const fromUser = toThemeId(user?.theme);
  if (fromUser) return fromUser;
  if (!user) {
    const c = (await cookies()).get(THEME_COOKIE)?.value;
    if (isThemeId(c)) return c;
  }
  return appDefaultTheme();
}
