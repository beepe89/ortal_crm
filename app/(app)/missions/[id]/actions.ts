"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { dateField, numField, withError } from "@/lib/forms";
import { audit } from "@/lib/audit";
import { promoteAccountIfClient } from "@/lib/crm";
import { readMissionForm } from "@/lib/missions";
import { activationProblems, costRate, fmtEur } from "@/lib/margin";
import { canSeeSellRate } from "@/lib/rates-access";
import type { Prisma } from "@prisma/client";

/** Loads what the ACTIVE check needs and returns the first problems, or null when the mission may go ACTIVE. */
async function activationError(missionId: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<string | null> {
  const m = await db.mission.findUnique({
    where: { id: missionId },
    include: { milestones: true, staffings: { include: { consultant: { include: { user: { select: { name: true } } } } } } },
  });
  if (!m) return "Mission introuvable.";
  const problems = activationProblems(m);
  return problems.length ? `La mission ne peut pas passer en Active : ${problems.slice(0, 4).join(" ")}${problems.length > 4 ? " …" : ""}` : null;
}

const STATUSES = ["DRAFT", "OPEN", "ACTIVE", "ON_HOLD", "CLOSED"] as const;

export async function updateMissionStatusAction(formData: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const missionId = String(formData.get("missionId"));
  const status = String(formData.get("status"));
  if (!(STATUSES as readonly string[]).includes(status)) redirect(withError(`/missions/${missionId}`, "Statut inconnu."));
  const before = await prisma.mission.findUnique({ where: { id: missionId } });
  if (!before) redirect("/missions");
  if (before.status === status) return;
  if (status === "ACTIVE") {
    const err = await activationError(missionId);
    if (err) redirect(withError(`/missions/${missionId}`, err));
  }
  await prisma.$transaction(async (tx) => {
    await tx.mission.update({ where: { id: missionId }, data: { status: status as (typeof STATUSES)[number] } });
    await audit(user.id, "mission.status", { type: "Mission", id: missionId }, { status: { from: before.status, to: status } }, tx);
  });
  revalidatePath(`/missions/${missionId}`);
}

const asText = (v: unknown) =>
  v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(Number.isNaN(Number(v)) ? v : Number(v));

export async function updateMissionAction(fd: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const id = String(fd.get("missionId") ?? "");
  const before = await prisma.mission.findUnique({ where: { id } });
  if (!before) redirect("/missions");
  const fail = (m: string): never => redirect(withError(`/missions/${id}/edit`, m));

  const data = await readMissionForm(fd, before.managerId);
  if (typeof data === "string") return fail(data);
  const accountChanged = data.accountId !== before.accountId;
  if (accountChanged || data.opportunityId !== before.opportunityId) {
    // jours déjà déclarés : le client de la mission ne change plus (exports, validations)
    const declared = await prisma.activityEntry.count({ where: { staffing: { missionId: id } } });
    if (declared > 0) return fail("Des jours ont déjà été déclarés sur cette mission : son compte et son opportunité ne peuvent plus changer.");
  }

  const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const k of ["title", "accountId", "opportunityId", "description", "status", "startDate", "endDate", "budget", "managerId"] as const) {
    const a = asText(before[k]), b = asText(data[k]);
    if (a !== b) changes[k] = { from: a, to: b };
  }
  if (Object.keys(changes).length === 0) redirect(`/missions/${id}`);
  if (data.status === "ACTIVE" && before.status !== "ACTIVE") {
    const err = await activationError(id);
    if (err) return fail(err);
  }

  await prisma.$transaction(async (tx) => {
    await tx.mission.update({ where: { id }, data });
    // les contacts associés appartiennent à l'ancien compte
    if (accountChanged) await tx.missionContact.deleteMany({ where: { missionId: id } });
    await audit(user.id, "mission.update", { type: "Mission", id }, changes, tx);
    await promoteAccountIfClient(tx, data.accountId);
  });
  revalidatePath(`/missions/${id}`);
  redirect(`/missions/${id}?saved=1`);
}

/** Rates of a staffing, read and checked; ADMIN sets both, the mission's manager the sell rate only. */
function readRates(fd: FormData) {
  const sellRate = numField(fd, "sellRate", 0.01);
  const consultantRate = numField(fd, "consultantRate", 0.01);
  if (sellRate === undefined) return "Le TJM client doit être un montant positif.";
  if (consultantRate === undefined) return "Le taux consultant doit être un montant positif.";
  return { sellRate, consultantRate };
}

export async function addStaffingAction(formData: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const missionId = String(formData.get("missionId"));
  const fail = (msg: string): never => redirect(withError(`/missions/${missionId}`, msg));
  const mission = await prisma.mission.findUnique({ where: { id: missionId } });
  if (!mission) redirect("/missions");

  const consultantId = String(formData.get("consultantId") ?? "");
  const startDate = dateField(formData, "startDate");
  const endDate = dateField(formData, "endDate");
  const allocation = numField(formData, "allocation", 1, 100);
  const rates = readRates(formData);
  if (typeof rates === "string") return fail(rates);

  const consultant = await prisma.consultant.findFirst({ where: { id: consultantId, active: true } });
  if (!consultant) return fail("Choisis un consultant actif.");
  if (!startDate) return fail("La date de début du staffing est obligatoire.");
  if (endDate === undefined) return fail("La date de fin n'est pas valide.");
  if (endDate && endDate < startDate) return fail("La date de fin doit être postérieure à la date de début.");
  if (allocation === undefined) return fail("L'allocation doit être comprise entre 1 et 100 %.");

  // rights: sell rate for whoever sees it on this mission, consultant rate for ADMIN; a freelance's rate
  // defaults to their reference rate (spec F3: pre-filled from targetRate)
  const sellRate = canSeeSellRate(user, mission!) ? rates.sellRate : null;
  const consultantRate = consultant.contractType === "FREELANCE" ? (user.role === "ADMIN" && rates.consultantRate !== null ? rates.consultantRate : consultant.targetRate) : null;
  const cost = costRate({ consultantRate, consultant });
  if (sellRate !== null && cost !== null && sellRate < Number(cost) && formData.get("confirmNegative") !== "on") {
    return fail(`Marge négative : TJM client ${fmtEur(sellRate)} inférieur au coût ${fmtEur(Number(cost))}. Coche « Confirmer une marge négative » pour enregistrer quand même.`);
  }

  await prisma.$transaction(async (tx) => {
    const st = await tx.staffing.create({
      data: { missionId, consultantId, role: String(formData.get("role") ?? "").trim() || "Consultant", allocation: allocation ?? 100, startDate, endDate, sellRate, consultantRate },
    });
    await audit(user.id, "staffing.rate_change", { type: "Mission", id: missionId }, { staffingId: st.id, consultant: consultantId, sellRate: { from: null, to: sellRate }, consultantRate: { from: null, to: consultantRate === null ? null : Number(consultantRate) } }, tx);
  });
  revalidatePath(`/missions/${missionId}`);
}

/** Changes the rates of a staffing (ADMIN; the mission's manager: sell rate only). Every change is audited with old and new values. */
export async function updateStaffingRatesAction(fd: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const staffingId = String(fd.get("staffingId") ?? "");
  const st = await prisma.staffing.findUnique({ where: { id: staffingId }, include: { mission: true, consultant: true } });
  if (!st) redirect("/missions");
  const fail = (msg: string): never => redirect(withError(`/missions/${st!.missionId}`, msg));
  if (!canSeeSellRate(user, st!.mission)) return fail("Tu ne peux pas modifier les taux de cette mission.");
  const rates = readRates(fd);
  if (typeof rates === "string") return fail(rates);
  const sellRate = rates.sellRate;
  const consultantRate = user.role === "ADMIN" ? (st!.consultant.contractType === "FREELANCE" ? rates.consultantRate : null) : st!.consultantRate === null ? null : Number(st!.consultantRate);
  const cost = costRate({ consultantRate, consultant: st!.consultant });
  if (sellRate !== null && cost !== null && sellRate < Number(cost) && fd.get("confirmNegative") !== "on") {
    return fail(`Marge négative : TJM client ${fmtEur(sellRate)} inférieur au coût ${fmtEur(Number(cost))}. Coche « Confirmer une marge négative » pour enregistrer quand même.`);
  }
  const before = { sellRate: st!.sellRate === null ? null : Number(st!.sellRate), consultantRate: st!.consultantRate === null ? null : Number(st!.consultantRate) };
  const changes: Record<string, { from: number | null; to: number | null }> = {};
  if (before.sellRate !== sellRate) changes.sellRate = { from: before.sellRate, to: sellRate };
  if (before.consultantRate !== consultantRate) changes.consultantRate = { from: before.consultantRate, to: consultantRate };
  if (!Object.keys(changes).length) redirect(`/missions/${st!.missionId}`);
  await prisma.$transaction(async (tx) => {
    await tx.staffing.update({ where: { id: st!.id }, data: { sellRate, consultantRate } });
    await audit(user.id, "staffing.rate_change", { type: "Mission", id: st!.missionId }, { staffingId: st!.id, consultant: st!.consultantId, ...changes }, tx);
  });
  revalidatePath(`/missions/${st!.missionId}`);
  redirect(`/missions/${st!.missionId}?saved=rates`);
}

/** Billing type and fixed amount (ADMIN). An ACTIVE mission must stay valid after the change. */
export async function updateBillingAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const missionId = String(fd.get("missionId") ?? "");
  const m = await prisma.mission.findUnique({ where: { id: missionId } });
  if (!m) redirect("/missions");
  const fail = (msg: string): never => redirect(withError(`/missions/${missionId}`, msg));
  const billingType = fd.get("billingType") === "FIXED_PRICE" ? "FIXED_PRICE" : "TIME_AND_MATERIALS";
  const fixedAmount = numField(fd, "fixedAmount", 0.01);
  if (fixedAmount === undefined) return fail("Le montant forfaitaire doit être un montant positif.");
  if (billingType === "FIXED_PRICE" && fixedAmount === null) return fail("Indique le montant forfaitaire.");
  const data = { billingType, fixedAmount: billingType === "FIXED_PRICE" ? fixedAmount : null } as const;
  await prisma.$transaction(async (tx) => {
    await tx.mission.update({ where: { id: missionId }, data });
    if (m!.status === "ACTIVE") {
      const err = await activationError(missionId, tx);
      if (err) throw new Error(err);
    }
    await audit(user.id, "mission.billing", { type: "Mission", id: missionId }, {
      billingType: { from: m!.billingType, to: billingType },
      fixedAmount: { from: m!.fixedAmount === null ? null : Number(m!.fixedAmount), to: data.fixedAmount },
    }, tx);
  }).catch((e: Error) => fail(e.message));
  revalidatePath(`/missions/${missionId}`);
  redirect(`/missions/${missionId}?saved=billing`);
}

export async function addMilestoneAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const missionId = String(fd.get("missionId") ?? "");
  const fail = (msg: string): never => redirect(withError(`/missions/${missionId}`, msg));
  const label = String(fd.get("label") ?? "").trim();
  const amount = numField(fd, "amount", 0.01);
  const dueDate = dateField(fd, "dueDate");
  if (!label) return fail("Donne un libellé au jalon.");
  if (!amount) return fail("Le montant du jalon doit être positif.");
  if (!dueDate) return fail("La date d'échéance du jalon est obligatoire.");
  const m = await prisma.mission.findUnique({ where: { id: missionId } });
  if (!m || m.billingType !== "FIXED_PRICE") return fail("Les jalons concernent les missions au forfait.");
  await prisma.$transaction(async (tx) => {
    const ms = await tx.billingMilestone.create({ data: { missionId, label, amount, dueDate } });
    await audit(user.id, "milestone.add", { type: "Mission", id: missionId }, { milestoneId: ms.id, label, amount, dueDate: dueDate.toISOString().slice(0, 10) }, tx);
  });
  revalidatePath(`/missions/${missionId}`);
  redirect(`/missions/${missionId}?saved=milestone`);
}

export async function updateMilestoneAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const id = String(fd.get("milestoneId") ?? "");
  const ms = await prisma.billingMilestone.findUnique({ where: { id }, include: { mission: true } });
  if (!ms) redirect("/missions");
  const fail = (msg: string): never => redirect(withError(`/missions/${ms!.missionId}`, msg));
  const intent = String(fd.get("intent") ?? "");
  await prisma.$transaction(async (tx) => {
    if (intent === "delete") {
      await tx.billingMilestone.delete({ where: { id } });
      await audit(user.id, "milestone.delete", { type: "Mission", id: ms!.missionId }, { label: ms!.label, amount: Number(ms!.amount) }, tx);
    } else {
      const status = intent === "invoiced" ? "INVOICED" : intent === "cancelled" ? "CANCELLED" : "PLANNED";
      await tx.billingMilestone.update({ where: { id }, data: { status } });
      await audit(user.id, "milestone.status", { type: "Mission", id: ms!.missionId }, { label: ms!.label, status: { from: ms!.status, to: status } }, tx);
    }
    // an ACTIVE fixed-price mission keeps milestones equal to its fixed amount
    if (ms!.mission.status === "ACTIVE" && (intent === "delete" || intent === "cancelled")) {
      const err = await activationError(ms!.missionId, tx);
      if (err) throw new Error(err);
    }
  }).catch((e: Error) => fail(e.message));
  revalidatePath(`/missions/${ms!.missionId}`);
  redirect(`/missions/${ms!.missionId}`);
}

export async function removeStaffingAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");
  const staffingId = String(formData.get("staffingId"));
  const missionId = String(formData.get("missionId"));

  const staffing = await prisma.staffing.findUnique({ where: { id: staffingId } });
  if (!staffing || staffing.missionId !== missionId) redirect(`/missions/${missionId}`);

  // Des jours déclarés sur ce staffing justifient l'affectation : on ne la retire pas, on la clôt.
  const logged = await prisma.activityEntry.count({ where: { staffingId } });
  if (logged > 0) {
    redirect(
      withError(
        `/missions/${missionId}`,
        `Impossible de retirer ce staffing : ${logged} jour(s) déclaré(s) dans les comptes rendus d'activité s'y rapportent. Renseigne plutôt une date de fin.`,
      ),
    );
  }

  await prisma.staffing.delete({ where: { id: staffingId } });
  revalidatePath(`/missions/${missionId}`);
}
