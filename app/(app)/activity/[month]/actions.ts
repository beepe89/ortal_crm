"use server";

import { revalidatePath } from "next/cache";
import type { ActivityKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { formatMonth, isoDate, parseMonth } from "@/lib/calendar";
import {
  canDo,
  loadMonthStaffings,
  incompleteRates,
  prefill,
  validateEntries,
  type EntryInput,
} from "@/lib/activity";
import { resolveTarget } from "../access";
import { checkReport, hasBlocking, type Finding } from "@/lib/activity-checks";

export type GridState =
  | null
  | { ok: false; errors: string[]; findings?: Finding[] }
  | { ok: true; message: string; manualDates?: string[]; findings: Finding[] };

const KINDS: ActivityKind[] = ["BILLABLE", "INTERNAL", "ABSENCE"];

/** Lit les lignes envoyées par la grille (JSON) ; ignore les cases à 0. */
function parseEntries(raw: FormDataEntryValue | null): EntryInput[] | null {
  try {
    const list = JSON.parse(String(raw ?? "[]")) as { date: string; kind: string; staffingId: string | null; days: number }[];
    if (!Array.isArray(list)) return null;
    const out: EntryInput[] = [];
    for (const e of list) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !KINDS.includes(e.kind as ActivityKind)) return null;
      const days = Number(e.days);
      if (days === 0) continue;
      out.push({ date: new Date(`${e.date}T00:00:00Z`), kind: e.kind as ActivityKind, staffingId: e.staffingId || null, days });
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Enregistre la grille d'un rapport, puis selon `intent` : rien de plus (save), soumission (submit)
 * ou pré-remplissage des jours ouvrés restants (prefill). Toutes les règles sont vérifiées ici.
 */
export async function saveReportAction(_prev: GridState, fd: FormData): Promise<GridState> {
  const user = await requireUser();
  const month = parseMonth(String(fd.get("month") ?? ""));
  if (!month) return { ok: false, errors: ["Mois invalide."] };
  const target = await resolveTarget(user, String(fd.get("consultantId") ?? "") || null);
  if (target.kind !== "ok") return { ok: false, errors: ["Tu ne peux pas modifier ce compte rendu."] };
  const { consultant, isOwner, onBehalf } = target;
  const intent = String(fd.get("intent") ?? "save");

  const report = await prisma.activityReport.findUnique({ where: { consultantId_month: { consultantId: consultant.id, month } } });
  const status = report?.status ?? "DRAFT";
  const actor = { role: user.role, isOwner };
  if (!canDo("edit", status, actor)) return { ok: false, errors: ["Ce compte rendu n'est plus modifiable."] };

  let entries = parseEntries(fd.get("entries"));
  if (!entries) return { ok: false, errors: ["Saisie illisible, recharge la page."] };
  const staffings = await loadMonthStaffings(consultant.id, month);

  let manualDates: Date[] = [];
  if (intent === "prefill") {
    const filled = prefill(month, staffings, entries);
    entries = [...entries, ...filled.entries];
    manualDates = filled.manualDates;
  }

  const errors = validateEntries(month, consultant.id, staffings, entries);
  if (errors.length) return { ok: false, errors };
  if (intent === "submit" && entries.length === 0) return { ok: false, errors: ["Rien à soumettre : le compte rendu est vide."] };

  // F2 consistency checks (C1–C6): a blocking finding prevents submission, warnings never do
  const comment = String(fd.get("comment") ?? "").trim() || null;
  // C7 (rates) is computed for an ADMIN only; findings never carry it to anyone else
  const incomplete = user.role === "ADMIN" ? await incompleteRates(staffings.map((s) => s.id)) : new Set<string>();
  const findings = checkReport(
    { month, consultantId: consultant.id, entries, comment },
    staffings.map((s) => ({ ...s, missionStatus: s.mission.status, missionTitle: s.mission.title, ratesIncomplete: incomplete.has(s.id) })),
  ).filter((f) => !f.adminOnly || user.role === "ADMIN");
  if (intent === "submit" && hasBlocking(findings)) {
    return { ok: false, errors: findings.filter((f) => f.severity === "block").map((f) => f.message), findings };
  }

  await prisma.$transaction(async (tx) => {
    const r = await tx.activityReport.upsert({
      where: { consultantId_month: { consultantId: consultant.id, month } },
      create: { consultantId: consultant.id, month, comment },
      update: { comment },
    });
    await tx.activityEntry.deleteMany({ where: { reportId: r.id } });
    if (entries!.length) {
      await tx.activityEntry.createMany({
        data: entries!.map((e) => ({ reportId: r.id, date: e.date, kind: e.kind, staffingId: e.staffingId, days: e.days })),
      });
    }
    if (intent === "submit") {
      await tx.activityReport.update({
        where: { id: r.id },
        data: { status: "SUBMITTED", submittedAt: new Date(), submittedById: user.id, rejectionReason: null, validatedAt: null, validatedById: null },
      });
      await audit(user.id, "activity.submit", { type: "ActivityReport", id: r.id }, {
        consultantId: consultant.id, month: formatMonth(month), onBehalf,
      }, tx);
    }
  });

  const base = `/activity/${formatMonth(month)}`;
  revalidatePath(base);
  revalidatePath("/activity");
  if (intent === "submit") {
    return { ok: true, findings, message: onBehalf ? `Compte rendu soumis pour ${consultant.user.name}.` : "Compte rendu soumis à validation." };
  }
  if (intent === "prefill") {
    return {
      ok: true,
      message: manualDates.length
        ? "Jours ouvrés remplis, sauf les jours ci-dessous."
        : "Jours ouvrés remplis d'après tes staffings.",
      manualDates: manualDates.map(isoDate),
      findings,
    };
  }
  return { ok: true, findings, message: "Compte rendu enregistré." };
}
