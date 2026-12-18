import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type Target =
  | { kind: "ok"; consultant: { id: string; userId: string; active: boolean; user: { id: string; name: string } }; isOwner: boolean; onBehalf: boolean }
  | { kind: "forbidden" }
  | { kind: "notfound" }
  | { kind: "noprofile" };

/**
 * Rapport visé par une page ou une action.
 * - sans `consultantId` : le rapport de l'utilisateur (s'il a un profil consultant ; pas pour COMMERCIAL) ;
 * - avec `consultantId` : réservé à l'ADMIN (saisie pour le compte d'un consultant). Vérifié ici, côté serveur,
 *   par la page comme par chaque action : un autre rôle reçoit `forbidden`, quel que soit l'identifiant passé.
 */
export async function resolveTarget(user: User, consultantId?: string | null): Promise<Target> {
  const include = { user: { select: { id: true, name: true } } } as const;
  if (consultantId) {
    if (user.role !== "ADMIN") return { kind: "forbidden" };
    const c = await prisma.consultant.findUnique({ where: { id: consultantId }, include });
    if (!c) return { kind: "notfound" };
    return { kind: "ok", consultant: c, isOwner: c.userId === user.id, onBehalf: c.userId !== user.id };
  }
  if (user.role === "COMMERCIAL") return { kind: "noprofile" };
  const c = await prisma.consultant.findUnique({ where: { userId: user.id }, include });
  if (!c) return { kind: "noprofile" };
  return { kind: "ok", consultant: c, isOwner: true, onBehalf: false };
}
