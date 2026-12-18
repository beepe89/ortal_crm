"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { incentivesEnabled } from "@/lib/features";
import { audit } from "@/lib/audit";
import { dateField, numField, withError } from "@/lib/forms";
import { SPONSORSHIP_TYPES, isIn, overlaps } from "@/lib/crm";
import { isSeniority } from "@/lib/users";
import { parseSkillLevel } from "@/lib/skill-levels";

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
  if (!isIn(SPONSORSHIP_TYPES, type)) return back(consultantId, "Choisis le type de lien.");
  if (sponsorId === consultantId) return back(consultantId, "Un consultant ne peut pas être son propre référent.");
  const sponsor = await prisma.consultant.findFirst({ where: { id: sponsorId, active: true } });
  if (!sponsor) return back(consultantId, "Choisis un référent actif.");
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
  if (!endDate) return back(link.consultantId, "Indique la date de fin du lien.");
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

// ---------------------------------------------------------------------------
// Fiche profil (ADMIN, MANAGER) : informations, compétences, certifications, expériences
// ---------------------------------------------------------------------------

const EDITORS = ["ADMIN", "MANAGER"] as const;
const toProfile = (id: string, error?: string): never =>
  redirect(error ? withError(`/profiles/${id}`, error) : `/profiles/${id}?saved=1`);
const asText = (v: unknown) => (v === null || v === undefined ? null : String(Number.isNaN(Number(v)) ? v : Number(v)));

export async function updateProfileAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const id = String(fd.get("consultantId") ?? "");
  const before = await prisma.consultant.findUnique({ where: { id }, include: { skills: true } });
  if (!before) redirect("/profiles");
  const fail = (m: string): never => redirect(withError(`/profiles/${id}/edit`, m));

  const title = String(fd.get("title") ?? "").trim();
  const seniority = String(fd.get("seniority") ?? "");
  const targetRate = numField(fd, "targetRate", 0.01);
  // dailyCost: employees only, entered by ADMIN (spec F3); other roles keep the stored value
  const dailyCost = user.role === "ADMIN" ? numField(fd, "dailyCost", 0.01) : before.dailyCost;
  if (!title) return fail("Le poste est obligatoire.");
  if (!isSeniority(seniority)) return fail("Séniorité inconnue.");
  if (targetRate === undefined) return fail("Le TJM de référence doit être un montant positif.");
  if (dailyCost === undefined) return fail("Le coût journalier doit être un montant positif.");
  const sponsorUserId = String(fd.get("sponsorUserId") ?? "").trim() || null;
  const sponsor = sponsorUserId ? await prisma.user.findUnique({ where: { id: sponsorUserId }, select: { name: true, active: true } }) : null;
  if (sponsorUserId && (!sponsor || !sponsor.active)) return fail("Parrain inconnu ou compte désactivé.");
  if (sponsorUserId && sponsorUserId === before.userId) return fail("Un consultant ne peut pas être son propre parrain.");

  const data = {
    title,
    seniority,
    location: String(fd.get("location") ?? "").trim() || null,
    phone: String(fd.get("phone") ?? "").trim() || null,
    targetRate,
    dailyCost: before.contractType === "EMPLOYEE" ? dailyCost : before.dailyCost,
    sponsorUserId,
  };
  const skills = await prisma.skill.findMany({ select: { id: true } });
  const levels = skills
    .filter((s) => fd.get(`skill-${s.id}`) === "on")
    .map((s) => ({ skillId: s.id, level: parseSkillLevel(fd.get(`level-${s.id}`)) }));

  const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const k of ["title", "seniority", "location", "phone", "targetRate", "dailyCost"] as const) {
    const a = asText(before[k]), b = asText(data[k]);
    if (a !== b) changes[k] = { from: a, to: b };
  }
  if ((before.sponsorUserId ?? null) !== sponsorUserId) {
    const prev = before.sponsorUserId ? await prisma.user.findUnique({ where: { id: before.sponsorUserId }, select: { name: true } }) : null;
    changes.sponsorUserId = { from: prev?.name ?? null, to: sponsor?.name ?? null };
  }
  const key = (l: { skillId: string; level: number }[]) => l.map((x) => `${x.skillId}:${x.level}`).sort().join(",");
  const skillsChanged = key(before.skills) !== key(levels);

  await prisma.$transaction(async (tx) => {
    await tx.consultant.update({ where: { id }, data });
    if (skillsChanged) {
      await tx.consultantSkill.deleteMany({ where: { consultantId: id } });
      await tx.consultantSkill.createMany({ data: levels.map((l) => ({ ...l, consultantId: id })) });
      await audit(user.id, "consultant.skills", { type: "Consultant", id }, { skills: { from: String(before.skills.length), to: String(levels.length) } }, tx);
    }
    // le TJM est une donnée sensible : chaque changement est tracé
    if (Object.keys(changes).length) await audit(user.id, "consultant.update", { type: "Consultant", id }, changes, tx);
  });
  revalidatePath(`/profiles/${id}`);
  toProfile(id);
}

export async function addCertificationAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const id = String(fd.get("consultantId") ?? "");
  if (!(await prisma.consultant.findUnique({ where: { id } }))) redirect("/profiles");
  const name = String(fd.get("name") ?? "").trim();
  const obtainedAt = dateField(fd, "obtainedAt");
  if (!name) return toProfile(id, "Le nom de la certification est obligatoire.");
  if (obtainedAt === undefined) return toProfile(id, "La date d'obtention n'est pas valide.");
  await prisma.$transaction(async (tx) => {
    const c = await tx.certification.create({
      data: { consultantId: id, name, issuer: String(fd.get("issuer") ?? "").trim() || null, obtainedAt },
    });
    await audit(user.id, "certification.add", { type: "Consultant", id }, { name: { from: null, to: c.name } }, tx);
  });
  revalidatePath(`/profiles/${id}`);
  toProfile(id);
}

export async function deleteCertificationAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const cert = await prisma.certification.findUnique({ where: { id: String(fd.get("certificationId") ?? "") } });
  if (!cert) redirect("/profiles");
  await prisma.$transaction(async (tx) => {
    await tx.certification.delete({ where: { id: cert.id } });
    await audit(user.id, "certification.delete", { type: "Consultant", id: cert.consultantId }, { name: { from: cert.name, to: null } }, tx);
  });
  revalidatePath(`/profiles/${cert.consultantId}`);
  toProfile(cert.consultantId);
}

export async function addExperienceAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const id = String(fd.get("consultantId") ?? "");
  if (!(await prisma.consultant.findUnique({ where: { id } }))) redirect("/profiles");
  const title = String(fd.get("title") ?? "").trim();
  const client = String(fd.get("client") ?? "").trim();
  const startDate = dateField(fd, "startDate");
  const endDate = dateField(fd, "endDate");
  if (!title || !client) return toProfile(id, "Le projet et le client de l'expérience sont obligatoires.");
  if (!startDate) return toProfile(id, "La date de début de l'expérience est obligatoire.");
  if (endDate === undefined) return toProfile(id, "La date de fin n'est pas valide.");
  if (endDate && endDate < startDate) return toProfile(id, "La date de fin doit être postérieure à la date de début.");
  await prisma.$transaction(async (tx) => {
    const e = await tx.experience.create({
      data: { consultantId: id, title, client, startDate, endDate, description: String(fd.get("description") ?? "").trim() || null },
    });
    await audit(user.id, "experience.add", { type: "Consultant", id }, { title: { from: null, to: `${e.title} (${e.client})` } }, tx);
  });
  revalidatePath(`/profiles/${id}`);
  toProfile(id);
}

export async function deleteExperienceAction(fd: FormData) {
  const user = await requireRole(...EDITORS);
  const exp = await prisma.experience.findUnique({ where: { id: String(fd.get("experienceId") ?? "") } });
  if (!exp) redirect("/profiles");
  await prisma.$transaction(async (tx) => {
    await tx.experience.delete({ where: { id: exp.id } });
    await audit(user.id, "experience.delete", { type: "Consultant", id: exp.consultantId }, { title: { from: `${exp.title} (${exp.client})`, to: null } }, tx);
  });
  revalidatePath(`/profiles/${exp.consultantId}`);
  toProfile(exp.consultantId);
}
