// Who may see or change what on a consultant's profile (WO-002 rights table). Pure predicates, used by
// the loaders, server actions and the file route; tested in tests/profile-access.test.ts.
import type { Role } from "@prisma/client";

export type Actor = { id: string; role: Role };
type ConsultantRef = { userId: string } | null;

const own = (actor: Actor, c: ConsultantRef) => !!c && c.userId === actor.id;

/** Import a CV: ADMIN and COMMERCIAL on any profile (or a new one), a consultant on their own. */
export const canImportCv = (actor: Actor, consultant: ConsultantRef) =>
  actor.role === "ADMIN" || actor.role === "COMMERCIAL" || (actor.role === "CONSULTANT" && own(actor, consultant));

/** Open or apply an import: the same people, for the profile the import belongs to. */
export const canSeeImport = (actor: Actor, imp: { createdById: string; consultant: ConsultantRef }) =>
  actor.role === "ADMIN" ||
  actor.role === "COMMERCIAL" ||
  (actor.role === "CONSULTANT" && own(actor, imp.consultant) && imp.consultant !== null);

/** Supplier record: ADMIN reads and edits; the consultant reads their own. */
export const canSeeSupplier = (actor: Actor, consultant: ConsultantRef) => actor.role === "ADMIN" || own(actor, consultant);
export const canEditSupplier = (actor: Actor) => actor.role === "ADMIN";

/** Compliance documents: ADMIN, or the consultant for their own; only ADMIN marks them verified. */
export const canUploadCompliance = (actor: Actor, consultant: ConsultantRef) => actor.role === "ADMIN" || own(actor, consultant);
export const canVerifyCompliance = (actor: Actor) => actor.role === "ADMIN";

/** Off-catalogue skills are created only by an ADMIN; for others they stay pending. */
export const canCreateCatalogSkill = (actor: Actor) => actor.role === "ADMIN";
