"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { EvidenceSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { runSource } from "@/lib/radar/collect";
import { confirmResolution, ignoreResolution, ResolveError } from "@/lib/radar/resolve";
import { addDocument, RadarUploadError } from "@/lib/radar/upload";
import { askRadar, encodeQuery } from "@/lib/radar/ask";
import { applyWeights, rejectWeights, WeightsError } from "@/lib/radar/refit";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const KINDS: EvidenceSource[] = ["JOB_POSTING", "BOAMP", "TED", "DECP", "BODACC", "PRESS"];

// ---------------------------------------------------------------- sources (ADMIN)
export async function saveSourceAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const id = s(fd, "id");
  const kind = s(fd, "kind") as EvidenceSource;
  const label = s(fd, "label");
  if (!label) redirect(`/radar/sources?error=${encodeURIComponent("Le nom est obligatoire.")}`);
  if (!KINDS.includes(kind)) redirect(`/radar/sources?error=${encodeURIComponent("Type de source inconnu.")}`);
  let config: Record<string, unknown>;
  if (kind === "PRESS" && fd.get("gdelt")) {
    config = { gdelt: true, query: s(fd, "query"), fetchArticle: false };
  } else if (kind === "PRESS") {
    const url = s(fd, "url");
    if (!/^https?:\/\/\S+$/.test(url)) redirect(`/radar/sources?error=${encodeURIComponent("Adresse du flux invalide.")}`);
    config = { url, fetchArticle: fd.get("fetchArticle") === "on" };
  } else {
    config = { terms: s(fd, "terms").split(",").map((t) => t.trim()).filter(Boolean) };
  }
  const active = fd.get("active") === "on";
  const row = id
    ? await prisma.radarSource.update({ where: { id }, data: { label, config: config as never, active } })
    : await prisma.radarSource.create({ data: { kind, label, config: config as never, active } });
  await audit(user.id, id ? "radar.source_update" : "radar.source_create", { type: "RadarSource", id: row.id }, { label, kind, active });
  revalidatePath("/radar/sources");
  redirect(`/radar/sources?saved=1#src-${row.id}`);
}

export async function deleteSourceAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const id = s(fd, "id");
  const row = await prisma.radarSource.delete({ where: { id } });
  await audit(user.id, "radar.source_delete", { type: "RadarSource", id }, { label: row.label });
  revalidatePath("/radar/sources");
  redirect("/radar/sources?saved=1");
}

/** « Tester »: runs the source on the last 7 days without saving. */
export async function testSourceAction(fd: FormData) {
  await requireRole("ADMIN");
  const id = s(fd, "id");
  const src = await prisma.radarSource.findUnique({ where: { id } });
  if (!src) redirect("/radar/sources");
  let q: URLSearchParams;
  try {
    const items = await runSource(src, new Date(), { dryRun: true, sinceDays: 7 });
    q = new URLSearchParams({ tested: id, count: String(items.length), sample: items.slice(0, 3).map((i) => i.title.slice(0, 90)).join(" | ") });
  } catch (e) {
    q = new URLSearchParams({ tested: id, testError: e instanceof Error ? e.message.slice(0, 200) : String(e) });
  }
  redirect(`/radar/sources?${q}#src-${id}`);
}

export async function addDocumentAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const back = s(fd, "back") || "/radar/sources";
  const file = fd.get("file");
  const url = s(fd, "url");
  const accountId = s(fd, "accountId") || null;
  let q: string;
  try {
    const f = file instanceof File && file.size > 0 ? { bytes: Buffer.from(await file.arrayBuffer()), name: file.name, mime: file.type } : undefined;
    const r = await addDocument({ file: f, url: f ? undefined : url, accountId, userId: user.id });
    await audit(user.id, "radar.document_add", { type: "Evidence", id: "-" }, { name: f?.name ?? url, facts: r.facts });
    q = `added=${r.facts}`;
  } catch (e) {
    if (!(e instanceof RadarUploadError)) throw e;
    q = `error=${encodeURIComponent(e.message)}`;
  }
  revalidatePath(back);
  redirect(`${back}${back.includes("?") ? "&" : "?"}${q}`);
}

// ---------------------------------------------------------------- resolution (ADMIN, COMMERCIAL)
export async function confirmResolutionAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const accountId = s(fd, "accountId");
  try {
    const r = await confirmResolution(s(fd, "evidenceId"), user.id, accountId ? { accountId } : { create: true });
    revalidatePath("/radar/resolve");
    redirect(`/radar/resolve?linked=${r.linked}`);
  } catch (e) {
    if (e instanceof ResolveError) redirect(`/radar/resolve?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
}

export async function ignoreResolutionAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  try {
    await ignoreResolution(s(fd, "evidenceId"), user.id);
  } catch (e) {
    if (e instanceof ResolveError) redirect(`/radar/resolve?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath("/radar/resolve");
  redirect("/radar/resolve?ignored=1");
}

// ---------------------------------------------------------------- watch (WO-009)
export async function toggleWatchAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const accountId = s(fd, "accountId");
  const key = { userId_accountId: { userId: user.id, accountId } };
  const existing = await prisma.accountWatch.findUnique({ where: key });
  if (existing) await prisma.accountWatch.delete({ where: key });
  else await prisma.accountWatch.create({ data: { userId: user.id, accountId } });
  await audit(user.id, existing ? "radar.unwatch" : "radar.watch", { type: "Account", id: accountId }, {});
  revalidatePath(`/accounts/${accountId}`);
  redirect(`/accounts/${accountId}?tab=radar`);
}

// ---------------------------------------------------------------- ask the radar, weights (WO-011)
export async function askRadarAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const q = s(fd, "q").slice(0, 500);
  if (!q) redirect("/radar");
  const f = await askRadar(q, new Date());
  await audit(user.id, "radar.ask", { type: "Radar", id: "-" }, { question: q, refused: f.refused });
  redirect(`/radar?${new URLSearchParams({ q, f: encodeQuery(f) })}`);
}

export async function applyWeightsAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  try {
    const n = await applyWeights(s(fd, "id"), user.id);
    revalidatePath("/radar");
    redirect(`/radar/weights?applied=${n}`);
  } catch (e) {
    if (e instanceof WeightsError) redirect(`/radar/weights?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
}

export async function rejectWeightsAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  try {
    await rejectWeights(s(fd, "id"), user.id);
  } catch (e) {
    if (e instanceof WeightsError) redirect(`/radar/weights?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath("/radar/weights");
  redirect("/radar/weights?rejected=1");
}
