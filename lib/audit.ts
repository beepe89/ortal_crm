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
  "profile.import_apply": "Import de CV appliqué",
  "profile.import_discard": "Import de CV abandonné",
  "supplier.update": "Fiche fournisseur modifiée",
  "compliance.upload": "Document de conformité déposé",
  "compliance.verify": "Document vérifié sur urssaf.fr",
  "consultant.contract": "Type de contrat changé",
  "skill.proposal": "Compétence hors catalogue traitée",
  "job.run": "Tâche lancée à la main",
  "activity.remind_now": "Relance des comptes rendus lancée à la main",
  "staffing.rate_change": "Taux d'un staffing modifiés",
  "mission.billing": "Facturation de la mission modifiée",
  "milestone.add": "Jalon ajouté",
  "milestone.status": "Statut d'un jalon modifié",
  "milestone.delete": "Jalon supprimé",
  "signal.convert": "Signal converti en opportunité",
  "signal.dismiss": "Signal ignoré",
  "signal.snooze": "Signal reporté de 30 jours",
  "signal.watch": "Signal suivi",
  "signal.unwatch": "Signal remis dans la boîte",
  "signal.reopen": "Signal rouvert",
  "watch_query.create": "Requête de veille créée",
  "watch_query.update": "Requête de veille modifiée",
  "watch_query.delete": "Requête de veille supprimée",
  "mission.create": "Mission créée",
  "mission.update": "Mission modifiée",
  "mission.status": "Statut changé",
  "consultant.update": "Profil modifié",
  "consultant.skills": "Compétences modifiées",
  "certification.add": "Certification ajoutée",
  "certification.delete": "Certification retirée",
  "experience.add": "Expérience ajoutée",
  "experience.delete": "Expérience retirée",
  "opportunity.create": "Opportunité créée",
  "opportunity.update": "Opportunité modifiée",
  "opportunity.stage": "Étape changée",
  "activity.submit": "Compte rendu soumis",
  "activity.validate": "Compte rendu validé",
  "activity.reject": "Compte rendu refusé",
  "activity.reopen": "Compte rendu rouvert",
  "account.create": "Compte créé",
  "account.update": "Compte modifié",
  "account.status": "Statut du compte changé",
  "sponsorship.create": "Lien d'incentive créé",
  "sponsorship.close": "Lien d'incentive clos",
  "sponsorship.delete": "Lien d'incentive supprimé",
  "signal.end_client_confirm": "Client final confirmé",
  "signal.end_client_reject": "Client final écarté",
  "signal.end_client_convert": "Opportunité créée chez le client final",
};

/** Libellés des champs dans l'historique. */
export const FIELD_LABELS: Record<string, string> = {
  title: "titre", accountId: "compte", description: "description", estimatedAmount: "montant",
  probability: "probabilité", source: "source", expectedStart: "début prévu", durationMonths: "durée",
  ownerId: "responsable", name: "nom", email: "email", sector: "secteur", siren: "SIREN",
  website: "site", city: "ville", status: "statut", startDate: "début", endDate: "fin", budget: "budget",
  managerId: "manager", opportunityId: "opportunité", seniority: "séniorité", location: "localisation",
  phone: "téléphone", dailyRate: "TJM", targetRate: "TJM de référence", dailyCost: "coût journalier", sellRate: "TJM client", consultantRate: "taux consultant", billingType: "facturation", fixedAmount: "montant forfaitaire", skills: "compétences", sponsorUserId: "parrain Ortal",
};
