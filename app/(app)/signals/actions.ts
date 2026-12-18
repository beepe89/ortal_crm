"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { convertSignal, ConvertError } from "@/lib/market/convert";
import { DISMISS_REASONS } from "@/lib/market/view";

const back = (id: string, params: Record<string, string> = {}) => {
  const q = new URLSearchParams({ id, ...params });
  return redirect(`/signals?${q}`);
};
const signalOf = async (fd: FormData) => {
  const id = String(fd.get("signalId") ?? "");
  const s = await prisma.marketSignal.findUnique({ where: { id } });
  if (!s) redirect("/signals");
  return s;
};

export async function convertSignalAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const s = await signalOf(fd);
  let opportunityId: string;
  try {
    opportunityId = (await convertSignal(s.id, user.id, { useSiren: fd.get("useSiren") === "on" })).opportunityId;
  } catch (e) {
    if (e instanceof ConvertError) return back(s.id, { error: e.message });
    throw e;
  }
  revalidatePath("/signals");
  redirect(`/opportunities/${opportunityId}?fromSignal=1`);
}

export async function dismissSignalAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const s = await signalOf(fd);
  const reason = String(fd.get("reason") ?? "");
  if (!(reason in DISMISS_REASONS)) return back(s.id, { error: "Choisis un motif." });
  if (s.status === "CONVERTED") return back(s.id, { error: "Ce signal a déjà été converti." });
  await prisma.marketSignal.update({ where: { id: s.id }, data: { status: "DISMISSED", dismissReason: reason, dismissedById: user.id, dismissedAt: new Date(), snoozedUntil: null } });
  await audit(user.id, "signal.dismiss", { type: "MarketSignal", id: s.id }, { reason });
  revalidatePath("/signals");
  redirect("/signals?done=dismissed");
}

export async function snoozeSignalAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const s = await signalOf(fd);
  if (s.status === "CONVERTED") return back(s.id, { error: "Ce signal a déjà été converti." });
  const until = new Date(Date.now() + 30 * 86_400_000);
  await prisma.marketSignal.update({ where: { id: s.id }, data: { status: "SNOOZED", snoozedUntil: until } });
  await audit(user.id, "signal.snooze", { type: "MarketSignal", id: s.id }, { until: until.toISOString().slice(0, 10) });
  revalidatePath("/signals");
  redirect("/signals?done=snoozed");
}

export async function watchSignalAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const s = await signalOf(fd);
  if (s.status === "CONVERTED") return back(s.id, { error: "Ce signal a déjà été converti." });
  const next = s.status === "WATCHED" ? "OPEN" : "WATCHED";
  await prisma.marketSignal.update({ where: { id: s.id }, data: { status: next, snoozedUntil: null } });
  await audit(user.id, next === "WATCHED" ? "signal.watch" : "signal.unwatch", { type: "MarketSignal", id: s.id }, {});
  revalidatePath("/signals");
  back(s.id);
}

export async function reopenSignalAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const s = await signalOf(fd);
  if (s.status === "CONVERTED") return back(s.id, { error: "Ce signal a déjà été converti." });
  await prisma.marketSignal.update({ where: { id: s.id }, data: { status: "OPEN", dismissReason: null, dismissedById: null, dismissedAt: null, snoozedUntil: null } });
  await audit(user.id, "signal.reopen", { type: "MarketSignal", id: s.id }, {});
  revalidatePath("/signals");
  back(s.id);
}
