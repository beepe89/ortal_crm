"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { incentivesEnabled } from "@/lib/features";
import { audit } from "@/lib/audit";
import { dateField, numField, withError } from "@/lib/forms";
import { SPONSORSHIP_TYPES, isIn, overlaps } from "@/lib/crm";

const back = (consultantId: string, error?: string): never =>
  redirect(error ? withError(`/profiles/${consultantId}`, error) : `/profiles/${consultantId}#incentives`);

export async function addSponsorshipAction(fd: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  if (!incentivesEnabled()) redirect("/profiles");
  const consultantId = String(fd.get("consultantId") ?? "");
  const sponsorId = String(fd.get("sponsorId") ?? "");
  const type = String(fd.get("type") ?? "");
  const startDate = dateField(fd, "startDate");
  const endDate = dateField(fd, "endDate");
  const share = numField(fd, "sharePercent", 0.01, 100);
  const notes = String(fd.get("notes") ?? "").trim() || null;

  if (!(await prisma.consultant.findUnique({ where: { id: consultantId } }))) redirect("/profiles");
  if (!isIn(SPONSORSHIP_TYPES, type)) return back(consultantId, "Choisissez le type de lien.");
  if (sponsorId === consultantId) return back(consultantId, "Un consultant ne peut pas être son propre référent.");
  const sponsor = await prisma.consultant.findFirst({ where: { id: sponsorId, active: true } });
  if (!sponsor) return back(consultantId, "Choisissez un référent actif.");
  if (!startDate) return back(consultantId, "La date de début est obligatoire.");
  if (endDate === undefined) return back(consultantId, "La date de fin n'est pas valide.");
  if (endDate && endDate < startDate) return back(consultantId, "La date de fin doit être postérieure à la date de début.");
  if (share === undefined) return back(consultantId, "La part doit être comprise entre 0 et 100 %.");

  // Sur une même période et pour un même type : pas de doublon de référent, et parts cumulées <= 100 %.
  const sameType = await prisma.consultantSponsorship.findMany({ where: { consultantId, type } });
  const concurrent = sameType.filter((l) => overlaps(l.startDate, l.endDate, startDate, endDate));
  if (concurrent.some((l) => l.sponsorId === sponsorId)) {
    return back(consultantId, "Ce référent a déjà un lien de ce type sur cette période.");
  }
  const total = concurrent.reduce((sum, l) => sum + Number(l.sharePercent ?? 0), 0) + (share ?? 0);
  if (total > 100) {
    return back(consultantId, `Les parts cumulées pour ce type dépasseraient 100 % sur la période (${total} %).`);
  }

  await prisma.$transaction(async (tx) => {
    const l = await tx.consultantSponsorship.create({
      data: { consultantId, sponsorId, type, startDate, endDate, sharePercent: share, notes },
    });
    await audit(user.id, "sponsorship.create", { type: "Consultant", id: consultantId }, {
      sponsorshipId: l.id, sponsorId, type, startDate: startDate.toISOString().slice(0, 10), share,
    }, tx);
  });
  revalidatePath(`/profiles/${consultantId}`);
  back(consultantId);
}

export async function closeSponsorshipAction(fd: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  if (!incentivesEnabled()) redirect("/profiles");
  const id = String(fd.get("sponsorshipId") ?? "");
  const link = await prisma.consultantSponsorship.findUnique({ where: { id } });
  if (!link) redirect("/profiles");
  const endDate = dateField(fd, "endDate");
  if (!endDate) return back(link.consultantId, "Indiquez la date de fin du lien.");
  if (endDate < link.startDate) return back(link.consultantId, "La date de fin doit être postérieure à la date de début.");
  await prisma.$transaction(async (tx) => {
    await tx.consultantSponsorship.update({ where: { id }, data: { endDate } });
    await audit(user.id, "sponsorship.close", { type: "Consultant", id: link.consultantId }, {
      sponsorshipId: id, endDate: endDate.toISOString().slice(0, 10),
    }, tx);
  });
  revalidatePath(`/profiles/${link.consultantId}`);
  back(link.consultantId);
}

/** Réservé aux saisies erronées : un lien réel se clôt, il ne se supprime pas. */
export async function deleteSponsorshipAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  if (!incentivesEnabled()) redirect("/profiles");
  const id = String(fd.get("sponsorshipId") ?? "");
  const link = await prisma.consultantSponsorship.findUnique({ where: { id } });
  if (!link) redirect("/profiles");
  await prisma.$transaction(async (tx) => {
    await tx.consultantSponsorship.delete({ where: { id } });
    await audit(user.id, "sponsorship.delete", { type: "Consultant", id: link.consultantId }, {
      sponsorId: link.sponsorId, type: link.type, startDate: link.startDate.toISOString().slice(0, 10),
      endDate: link.endDate?.toISOString().slice(0, 10) ?? null, share: link.sharePercent ? Number(link.sharePercent) : null,
    }, tx);
  });
  revalidatePath(`/profiles/${link.consultantId}`);
  back(link.consultantId);
}
