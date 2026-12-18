"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { generateTempPassword, hashPassword, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { withError } from "@/lib/forms";
import { LlmError } from "@/lib/llm";
import { UploadError, fromFormFile } from "@/lib/files";
import { CvExtraction } from "@/lib/llm/prompts/cv-extract";
import { ImportError, applyImport, discardImport, runImport } from "@/lib/profile-import";
import { canImportCv } from "@/lib/profile-access";
import { loadImportForUser } from "@/lib/profile-loaders";
import { isEmail, normalizeEmail } from "@/lib/users";

const base = (consultantId: string | null) => (consultantId ? `/profiles/${consultantId}/import` : "/profiles/import");

/** Upload → text → LLM reading → review screen. Nothing is written on the profile here. */
export async function uploadCvAction(fd: FormData) {
  const user = await requireUser();
  const consultantId = String(fd.get("consultantId") ?? "") || null;
  const consultant = consultantId ? await prisma.consultant.findUnique({ where: { id: consultantId }, select: { userId: true } }) : null;
  if (consultantId && !consultant) redirect("/profiles");
  if (!canImportCv(user, consultant)) redirect(consultantId ? `/profiles/${consultantId}` : "/profiles");
  const fail = (m: string): never => redirect(withError(base(consultantId), m));

  const upload = await fromFormFile(fd.get("file"));
  if (!upload) return fail("Choisis un fichier PDF ou Word (.docx).");
  let importId: string;
  try {
    const imp = await runImport({ bytes: upload.bytes, fileName: upload.name, mime: upload.mime, consultantId, userId: user.id });
    importId = imp.id;
  } catch (e) {
    if (e instanceof ImportError || e instanceof UploadError) return fail(e.message);
    if (e instanceof LlmError) return fail("La lecture du document a échoué. Réessaie dans un instant ou complète la fiche à la main.");
    throw e;
  }
  redirect(`${base(consultantId)}/${importId}`);
}

/** Writes the ticked lines in one transaction; creates the account and profile first for a new profile. */
export async function applyImportAction(fd: FormData) {
  const user = await requireUser();
  const importId = String(fd.get("importId") ?? "");
  const imp = await loadImportForUser(user, importId);
  if (!imp) redirect("/profiles");
  const review = `${base(imp.consultantId)}/${imp.id}`;
  const fail = (m: string): never => redirect(withError(review, m));
  if (imp.status !== "PENDING_REVIEW") return fail("Cet import a déjà été traité.");

  const accepted = fd.getAll("accept").map(String);
  const levels: Record<string, number> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith("level:")) levels[k.slice(6)] = Number(v);

  let consultantId = imp.consultantId;
  if (!consultantId) {
    // new profile: the account is created with a temporary password to reset from Administration
    const name = String(fd.get("name") ?? "").trim();
    const email = normalizeEmail(fd.get("email"));
    if (!name) return fail("Le nom de la personne est obligatoire.");
    if (!isEmail(email)) return fail("Saisis l'email de connexion de la personne.");
    if (await prisma.user.findUnique({ where: { email } })) return fail(`Un compte existe déjà avec l'adresse ${email}.`);
    const x = CvExtraction.parse(imp.extracted);
    const created = await prisma.$transaction(async (tx) => {
      const c = await tx.consultant.create({
        data: {
          title: x.title?.value ?? "Consultant SAP",
          user: { create: { name, email, role: "CONSULTANT", passwordHash: hashPassword(generateTempPassword()), mustChangePassword: true } },
        },
      });
      await audit(user.id, "user.create", { type: "User", id: c.userId }, { email, role: "CONSULTANT", via: "import de CV" }, tx);
      await audit(user.id, "consultant.create", { type: "User", id: c.userId }, { consultantId: c.id, title: c.title }, tx);
      return c;
    });
    consultantId = created.id;
  }

  let count = 0;
  try {
    count = await applyImport({ importId: imp.id, consultantId, acceptedIds: accepted, levels, userId: user.id, isAdmin: user.role === "ADMIN" });
  } catch (e) {
    if (e instanceof ImportError) return fail(e.message);
    throw e;
  }
  redirect(`/profiles/${consultantId}?imported=${count}${imp.consultantId ? "" : "&created=1"}`);
}

export async function discardImportAction(fd: FormData) {
  const user = await requireUser();
  const imp = await loadImportForUser(user, String(fd.get("importId") ?? ""));
  if (!imp) redirect("/profiles");
  await discardImport(imp.id, user.id);
  redirect(imp.consultantId ? `/profiles/${imp.consultantId}` : "/profiles");
}
