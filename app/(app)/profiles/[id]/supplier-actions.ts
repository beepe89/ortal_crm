"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ComplianceDocType, ContractType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { dateField, numField, withError } from "@/lib/forms";
import { isIn } from "@/lib/crm";
import { DOC_TYPES, vigilanceExpiry } from "@/lib/compliance";
import { MB, UploadError, fromFormFile, saveFile } from "@/lib/files";
import { lookupCompany, type Company } from "@/lib/companies";
import { canEditSupplier, canUploadCompliance, canVerifyCompliance } from "@/lib/profile-access";
import { aliasKey } from "@/lib/profile-import";

const toProfile = (id: string, error?: string, anchor = ""): never =>
  redirect(error ? withError(`/profiles/${id}`, error) : `/profiles/${id}?saved=1${anchor}`);
const opt = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim() || null;

// ------------------------------------------------------------------ company lookup (supplier form)

export type LookupState = { results: Company[]; error: string | null };

export async function lookupCompanyAction(_prev: LookupState, fd: FormData): Promise<LookupState> {
  const user = await requireUser();
  if (!canEditSupplier(user)) return { results: [], error: "Réservé aux administrateurs." };
  const q = String(fd.get("q") ?? "").trim();
  if (!q) return { results: [], error: "Saisis un SIREN ou un nom de société." };
  try {
    const digits = q.replace(/\s/g, "");
    const results = await lookupCompany(/^\d{9}$/.test(digits) ? { siren: digits } : { query: q });
    return { results, error: results.length ? null : "Aucune société trouvée : complète les champs à la main." };
  } catch {
    return { results: [], error: "Annuaire des entreprises injoignable : complète les champs à la main." };
  }
}

// ------------------------------------------------------------------ supplier record (ADMIN)

export async function saveSupplierAction(fd: FormData) {
  const user = await requireUser();
  const consultantId = String(fd.get("consultantId") ?? "");
  if (!canEditSupplier(user)) redirect(`/profiles/${consultantId}`);
  const fail = (m: string): never => redirect(withError(`/profiles/${consultantId}/supplier`, m));
  const consultant = await prisma.consultant.findUnique({ where: { id: consultantId }, include: { supplier: true } });
  if (!consultant) redirect("/profiles");

  const companyName = String(fd.get("companyName") ?? "").trim();
  const siren = (opt(fd, "siren") ?? "").replace(/\s/g, "") || null;
  const siret = (opt(fd, "siret") ?? "").replace(/\s/g, "") || null;
  const paymentTermsDays = numField(fd, "paymentTermsDays", 0, 120);
  const contractStart = dateField(fd, "contractStart");
  const contractEnd = dateField(fd, "contractEnd");
  if (!companyName) return fail("La raison sociale est obligatoire.");
  if (siren && !/^\d{9}$/.test(siren)) return fail("Le SIREN doit comporter 9 chiffres.");
  if (siret && !/^\d{14}$/.test(siret)) return fail("Le SIRET doit comporter 14 chiffres.");
  if (paymentTermsDays === undefined) return fail("Le délai de paiement doit être compris entre 0 et 120 jours.");
  if (contractStart === undefined || contractEnd === undefined) return fail("Une date de contrat n'est pas valide.");
  if (contractStart && contractEnd && contractEnd < contractStart) return fail("La fin du contrat-cadre précède son début.");
  if (siren) {
    const other = await prisma.supplierProfile.findFirst({ where: { siren, consultantId: { not: consultantId } } });
    if (other) return fail(`Le SIREN ${siren} est déjà utilisé par une autre fiche fournisseur.`);
  }

  const data = {
    companyName,
    legalForm: opt(fd, "legalForm"),
    siren,
    siret,
    vatNumber: opt(fd, "vatNumber"),
    address: opt(fd, "address"),
    paymentTermsDays: paymentTermsDays === null ? null : Math.round(paymentTermsDays),
    contractStart,
    contractEnd,
    notes: opt(fd, "notes"),
    // the SIREN counts as verified when it came from the directory lookup and was not edited since
    sirenVerifiedAt: siren && fd.get("sirenVerified") === siren ? consultant.supplier?.sirenVerifiedAt ?? new Date() : null,
  };
  await prisma.$transaction(async (tx) => {
    await tx.supplierProfile.upsert({ where: { consultantId }, create: { consultantId, ...data }, update: data });
    await audit(user.id, "supplier.update", { type: "Consultant", id: consultantId }, { companyName: { from: consultant.supplier?.companyName ?? null, to: companyName } }, tx);
  });
  revalidatePath(`/profiles/${consultantId}`);
  toProfile(consultantId, undefined, "#fournisseur");
}

// ------------------------------------------------------------------ compliance documents

export async function uploadComplianceAction(fd: FormData) {
  const user = await requireUser();
  const consultantId = String(fd.get("consultantId") ?? "");
  const consultant = await prisma.consultant.findUnique({ where: { id: consultantId }, include: { supplier: true } });
  if (!consultant) redirect("/profiles");
  if (!canUploadCompliance(user, consultant)) toProfile(consultantId, "Tu ne peux pas déposer de document sur ce profil.");
  if (!consultant.supplier) toProfile(consultantId, "Renseigne d'abord la fiche fournisseur.");
  const type = String(fd.get("type") ?? "");
  const issuedAt = dateField(fd, "issuedAt");
  const manualExpiry = dateField(fd, "expiresAt");
  if (!isIn(DOC_TYPES, type)) return toProfile(consultantId, "Choisis le type de document.");
  if (!issuedAt) return toProfile(consultantId, "La date d'émission est obligatoire.");
  if (manualExpiry === undefined) return toProfile(consultantId, "La date d'échéance n'est pas valide.");
  const expiresAt = type === "URSSAF_VIGILANCE" ? vigilanceExpiry(issuedAt) : manualExpiry;
  if (expiresAt && expiresAt < issuedAt) return toProfile(consultantId, "L'échéance précède la date d'émission.");
  const upload = await fromFormFile(fd.get("file"));
  if (!upload) return toProfile(consultantId, "Joins le document (PDF ou image).");

  try {
    await prisma.$transaction(async (tx) => {
      const file = await saveFile(upload.bytes, {
        originalName: upload.name, mime: upload.mime, uploadedById: user.id, maxBytes: 10 * MB,
        allowedMimes: ["application/pdf", "image/png", "image/jpeg"],
      }, tx);
      const doc = await tx.complianceDocument.create({
        data: { supplierId: consultant.supplier!.id, type: type as ComplianceDocType, issuedAt, expiresAt, fileId: file.id, label: opt(fd, "label") },
      });
      await audit(user.id, "compliance.upload", { type: "Consultant", id: consultantId }, { documentId: doc.id, type }, tx);
    });
  } catch (e) {
    if (e instanceof UploadError) return toProfile(consultantId, e.message);
    throw e;
  }
  revalidatePath(`/profiles/${consultantId}`);
  toProfile(consultantId, undefined, "#conformite");
}

export async function verifyComplianceAction(fd: FormData) {
  const user = await requireUser();
  if (!canVerifyCompliance(user)) redirect("/dashboard");
  const doc = await prisma.complianceDocument.findUnique({ where: { id: String(fd.get("documentId") ?? "") }, include: { supplier: true } });
  if (!doc) redirect("/profiles");
  await prisma.$transaction(async (tx) => {
    await tx.complianceDocument.update({ where: { id: doc.id }, data: { verifiedById: user.id, verifiedAt: new Date() } });
    await audit(user.id, "compliance.verify", { type: "Consultant", id: doc.supplier.consultantId }, { documentId: doc.id }, tx);
  });
  revalidatePath(`/profiles/${doc.supplier.consultantId}`);
  toProfile(doc.supplier.consultantId, undefined, "#conformite");
}

// ------------------------------------------------------------------ contract type (ADMIN)

export async function setContractTypeAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const consultantId = String(fd.get("consultantId") ?? "");
  const value = String(fd.get("contractType") ?? "");
  if (!isIn(["EMPLOYEE", "FREELANCE"] as const, value)) toProfile(consultantId, "Type de contrat inconnu.");
  const before = await prisma.consultant.findUnique({ where: { id: consultantId } });
  if (!before) redirect("/profiles");
  if (before.contractType === value) toProfile(consultantId);
  await prisma.$transaction(async (tx) => {
    await tx.consultant.update({ where: { id: consultantId }, data: { contractType: value as ContractType } });
    await audit(user.id, "consultant.contract", { type: "Consultant", id: consultantId }, { contractType: { from: before.contractType, to: value } }, tx);
  });
  revalidatePath(`/profiles/${consultantId}`);
  toProfile(consultantId);
}

// ------------------------------------------------------------------ off-catalogue skills (ADMIN)

/** Creates the proposed skill in the catalogue, or maps it to an existing one (and records an alias). */
export async function resolveSkillProposalAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const proposal = await prisma.skillProposal.findUnique({ where: { id: String(fd.get("proposalId") ?? "") } });
  if (!proposal || proposal.status !== "PENDING") redirect("/profiles");
  const decision = String(fd.get("decision") ?? "");
  const mapTo = String(fd.get("skillId") ?? "");
  await prisma.$transaction(async (tx) => {
    if (decision === "reject") {
      await tx.skillProposal.update({ where: { id: proposal.id }, data: { status: "REJECTED", resolvedAt: new Date() } });
    } else {
      const skill =
        decision === "map" && mapTo
          ? await tx.skill.findUniqueOrThrow({ where: { id: mapTo } })
          : (await tx.skill.findFirst({ where: { name: { equals: proposal.name, mode: "insensitive" } } })) ??
            (await tx.skill.create({ data: { name: proposal.name, category: String(fd.get("category") ?? "").trim() || "À classer" } }));
      if (decision === "map") {
        const alias = aliasKey(proposal.name);
        await tx.skillAlias.upsert({ where: { alias }, create: { alias, skillId: skill.id }, update: { skillId: skill.id } });
      }
      await tx.consultantSkill.upsert({
        where: { consultantId_skillId: { consultantId: proposal.consultantId, skillId: skill.id } },
        create: { consultantId: proposal.consultantId, skillId: skill.id, level: proposal.suggestedLevel },
        update: { level: proposal.suggestedLevel },
      });
      await tx.skillProposal.update({ where: { id: proposal.id }, data: { status: "ACCEPTED", resolvedAt: new Date() } });
    }
    await audit(user.id, "skill.proposal", { type: "Consultant", id: proposal.consultantId }, { name: proposal.name, decision }, tx);
  });
  revalidatePath(`/profiles/${proposal.consultantId}`);
  toProfile(proposal.consultantId, undefined, "#competences");
}
