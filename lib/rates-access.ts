// "Who sees what" of spec F3, as pure predicates, plus redaction helpers used by loaders so that
// rates the viewer may not see never leave the server (not only hidden in the UI).
import type { Role } from "@prisma/client";

export type Viewer = { id: string; role: Role };

/** sellRate: ADMIN and COMMERCIAL all; MANAGER the missions they manage; CONSULTANT never. */
export const canSeeSellRate = (v: Viewer, mission: { managerId: string }) =>
  v.role === "ADMIN" || v.role === "COMMERCIAL" || (v.role === "MANAGER" && mission.managerId === v.id);

/** consultantRate: ADMIN all; a consultant their own staffings only. */
export const canSeeConsultantRate = (v: Viewer, consultantUserId: string) => v.role === "ADMIN" || v.id === consultantUserId;

/** dailyCost: ADMIN only. */
export const canSeeDailyCost = (v: Viewer) => v.role === "ADMIN";

/** targetRate (reference rate): profile editors and the consultant themself. */
export const canSeeTargetRate = (v: Viewer, consultantUserId: string) => v.role === "ADMIN" || v.role === "MANAGER" || v.id === consultantUserId;

/** Margin: amounts for ADMIN, percentage only for COMMERCIAL, nothing for others. */
export const marginView = (v: Viewer): "full" | "percent" | "none" => (v.role === "ADMIN" ? "full" : v.role === "COMMERCIAL" ? "percent" : "none");

/** Pages a consultant may open: their dashboard, their activity, their own profile (and its sub-pages). */
export const consultantMayOpen = (path: string, ownConsultantId: string | null) =>
  path === "/dashboard" || path.startsWith("/activity") || (!!ownConsultantId && (path === `/profiles/${ownConsultantId}` || path.startsWith(`/profiles/${ownConsultantId}/`)));

type Rated = { sellRate?: unknown; consultantRate?: unknown };

/** Removes the rates a viewer may not see from a staffing row (keys deleted, not nulled). */
export function redactStaffing<T extends Rated>(s: T, v: Viewer, ctx: { managerId: string; consultantUserId: string }): Omit<T, "sellRate" | "consultantRate"> & Partial<Pick<T, "sellRate" | "consultantRate">> {
  const out = { ...s } as T;
  if (!canSeeSellRate(v, { managerId: ctx.managerId })) delete out.sellRate;
  if (!canSeeConsultantRate(v, ctx.consultantUserId)) delete out.consultantRate;
  return out;
}

/** Removes targetRate and dailyCost from a consultant row when the viewer may not see them. */
export function redactConsultant<T extends { targetRate?: unknown; dailyCost?: unknown }>(c: T, v: Viewer, consultantUserId: string): T {
  const out = { ...c };
  if (!canSeeTargetRate(v, consultantUserId)) delete out.targetRate;
  if (!canSeeDailyCost(v)) delete out.dailyCost;
  return out;
}
