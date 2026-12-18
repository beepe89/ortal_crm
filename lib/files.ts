// Private file storage (spec "File storage"): files live under UPLOAD_DIR, never under /public,
// and are served only by app/files/[id]/route.ts after an access check.
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma, StoredFile } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const uploadDir = () => path.resolve(process.env.UPLOAD_DIR || "./var/uploads");

export class UploadError extends Error {}

export const MB = 1024 * 1024;

type Db = Prisma.TransactionClient | typeof prisma;

/** Stores bytes on disk and records them; checks size and type first. */
export async function saveFile(
  bytes: Buffer,
  meta: { originalName: string; mime: string; uploadedById: string | null; maxBytes?: number; allowedMimes?: string[] },
  db: Db = prisma,
): Promise<StoredFile> {
  if (bytes.length === 0) throw new UploadError("Le fichier est vide.");
  if (meta.maxBytes && bytes.length > meta.maxBytes) {
    throw new UploadError(`Le fichier dépasse ${Math.round(meta.maxBytes / MB)} Mo.`);
  }
  if (meta.allowedMimes && !meta.allowedMimes.includes(meta.mime)) throw new UploadError("Type de fichier non accepté.");
  const now = new Date();
  const safe = meta.originalName.normalize("NFKD").replace(/[^\w.-]+/g, "_").slice(-80) || "fichier";
  const rel = path.join(String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, "0"), `${randomBytes(8).toString("hex")}-${safe}`);
  const abs = path.join(uploadDir(), rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, bytes, { mode: 0o600 });
  return db.storedFile.create({
    data: {
      path: rel,
      originalName: meta.originalName.slice(0, 200),
      mime: meta.mime,
      size: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      uploadedById: meta.uploadedById,
    },
  });
}

/** Reads a stored file; the path is resolved inside UPLOAD_DIR only. */
export async function readStoredFile(file: Pick<StoredFile, "path">): Promise<Buffer> {
  const abs = path.resolve(uploadDir(), file.path);
  if (!abs.startsWith(uploadDir() + path.sep)) throw new UploadError("Chemin de fichier invalide.");
  return readFile(abs);
}

/** Uploaded File (from a server action's FormData) → Buffer and metadata. */
export async function fromFormFile(value: FormDataEntryValue | null): Promise<{ bytes: Buffer; name: string; mime: string } | null> {
  if (!value || typeof value === "string" || value.size === 0) return null;
  return { bytes: Buffer.from(await value.arrayBuffer()), name: value.name || "fichier", mime: value.type || "application/octet-stream" };
}

/**
 * Deletes files whose `deleteAfter` has passed. The row is kept with an emptied path when
 * a record still points to it (compliance documents), and removed otherwise.
 */
export async function cleanupExpiredFiles(now = new Date()): Promise<{ deleted: number }> {
  const expired = await prisma.storedFile.findMany({
    where: { deleteAfter: { lte: now } },
    include: { _count: { select: { complianceDocuments: true } } },
  });
  let deleted = 0;
  for (const f of expired) {
    if (f.path) await rm(path.resolve(uploadDir(), f.path), { force: true });
    if (f._count.complianceDocuments > 0) {
      await prisma.storedFile.update({ where: { id: f.id }, data: { path: "", deleteAfter: null } });
    } else {
      await prisma.storedFile.delete({ where: { id: f.id } });
    }
    deleted += 1;
  }
  return { deleted };
}
