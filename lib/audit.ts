import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type Db = Prisma.TransactionClient | typeof prisma;

/** Trace une action sensible. Passer `db` pour l'inscrire dans la même transaction que l'action. */
export async function audit(
  actorId: string | null,
  action: string,
  target: { type: string; id: string },
  details?: Prisma.InputJsonValue,
  db: Db = prisma,
): Promise<void> {
  await db.auditLog.create({
    data: { actorId, action, targetType: target.type, targetId: target.id, details },
  });
}

export const AUDIT_LABELS: Record<string, string> = {
  "user.create": "Compte créé",
  "user.update": "Compte modifié",
  "user.role": "Rôle changé",
  "user.deactivate": "Compte désactivé",
  "user.reactivate": "Compte réactivé",
  "user.password_reset": "Mot de passe réinitialisé",
  "user.password_change": "Mot de passe changé par l'utilisateur",
  "consultant.create": "Profil consultant créé",
  "account.create": "Compte créé",
  "account.update": "Compte modifié",
  "account.status": "Statut du compte changé",
  "sponsorship.create": "Lien d'incentive créé",
  "sponsorship.close": "Lien d'incentive clos",
  "sponsorship.delete": "Lien d'incentive supprimé",
};
