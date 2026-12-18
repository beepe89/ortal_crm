"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { THEME_COOKIE, isThemeId, toDbTheme } from "@/lib/theme";

/** Sidebar switch: saved on the user (all devices) and in a cookie (the login page follows it). */
export async function setThemeAction(fd: FormData) {
  const user = await requireUser();
  const t = String(fd.get("theme") ?? "");
  if (!isThemeId(t)) return;
  await prisma.user.update({ where: { id: user.id }, data: { theme: toDbTheme(t) } });
  (await cookies()).set(THEME_COOKIE, t, { path: "/", maxAge: 365 * 86_400, sameSite: "lax", httpOnly: false });
  revalidatePath("/", "layout");
  const back = String(fd.get("back") ?? "/dashboard");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/dashboard");
}

/** ADMIN: the app default for users who never chose. */
export async function setDefaultThemeAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const t = String(fd.get("theme") ?? "");
  if (!isThemeId(t)) return;
  await prisma.appSetting.upsert({ where: { key: "defaultTheme" }, create: { key: "defaultTheme", value: t }, update: { value: t } });
  await audit(user.id, "theme.default", { type: "AppSetting", id: "defaultTheme" }, { theme: t });
  revalidatePath("/", "layout");
  redirect("/admin/users?themeSaved=1");
}
