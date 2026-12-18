// Data loaders that apply lib/profile-access.ts: they return null when the user may not see the record.
import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canSeeImport, canSeeSupplier } from "@/lib/profile-access";

export async function loadImportForUser(user: Pick<User, "id" | "role">, importId: string) {
  const imp = await prisma.profileImport.findUnique({
    where: { id: importId },
    include: { consultant: { include: { user: { select: { id: true, name: true } } } }, createdBy: { select: { name: true } }, file: true },
  });
  if (!imp) return null;
  return canSeeImport(user, { createdById: imp.createdById, consultant: imp.consultant }) ? imp : null;
}

export async function loadSupplierForUser(user: Pick<User, "id" | "role">, consultantId: string) {
  const consultant = await prisma.consultant.findUnique({ where: { id: consultantId }, select: { userId: true } });
  if (!consultant || !canSeeSupplier(user, consultant)) return null;
  return prisma.supplierProfile.findUnique({
    where: { consultantId },
    include: { documents: { include: { verifiedBy: { select: { name: true } }, file: { select: { id: true, originalName: true, path: true } } }, orderBy: { issuedAt: "desc" } } },
  });
}

/** A stored file is visible to whoever may see the record that owns it. */
export async function canReadFile(user: Pick<User, "id" | "role">, fileId: string): Promise<boolean> {
  const file = await prisma.storedFile.findUnique({
    where: { id: fileId },
    include: {
      complianceDocuments: { select: { supplier: { select: { consultant: { select: { userId: true } } } } } },
      profileImports: { select: { createdById: true, consultant: { select: { userId: true } } } },
    },
  });
  if (!file || !file.path) return false;
  if (file.complianceDocuments.some((d) => canSeeSupplier(user, d.supplier.consultant))) return true;
  if (file.profileImports.some((i) => canSeeImport(user, i))) return true;
  return false;
}
