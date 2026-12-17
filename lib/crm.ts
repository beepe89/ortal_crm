import type { AccountStatus, ContactRole, OppStage, Prisma, SponsorshipType } from "@prisma/client";

export const ACCOUNT_STATUS_LABELS: Record<AccountStatus, string> = {
  PROSPECT: "Prospect",
  CLIENT: "Client",
  INACTIVE: "Inactif",
};
export const ACCOUNT_STATUSES = Object.keys(ACCOUNT_STATUS_LABELS) as AccountStatus[];

export const CONTACT_ROLE_LABELS: Record<ContactRole, string> = {
  DECISION_MAKER: "Décideur",
  BUYER: "Acheteur",
  BUSINESS_SPONSOR: "Sponsor métier",
  CLIENT_PM: "Chef de projet client",
  KEY_USER: "Utilisateur clé",
  OTHER: "Autre",
};
export const CONTACT_ROLES = Object.keys(CONTACT_ROLE_LABELS) as ContactRole[];

export const SPONSORSHIP_LABELS: Record<SponsorshipType, string> = {
  APPORTEUR: "Apporteur",
  MENTOR: "Mentor",
  AUTRE: "Autre",
};
export const SPONSORSHIP_TYPES = Object.keys(SPONSORSHIP_LABELS) as SponsorshipType[];

export const STAGE_LABELS: Record<OppStage, string> = {
  LEAD: "Prospect",
  QUALIFIED: "Qualifiée",
  PROPOSAL: "Proposition",
  NEGOTIATION: "Négociation",
  WON: "Gagnée",
  LOST: "Perdue",
};
export const STAGES = Object.keys(STAGE_LABELS) as OppStage[];

export const isIn = <T extends string>(list: readonly T[], v: string): v is T => (list as readonly string[]).includes(v);

export const contactName = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim();

/** Un prospect devient client dès qu'il a une mission ou une opportunité gagnée (jamais l'inverse automatiquement). */
export async function promoteAccountIfClient(db: Prisma.TransactionClient, accountId: string): Promise<boolean> {
  const res = await db.account.updateMany({
    where: {
      id: accountId,
      status: { not: "CLIENT" },
      OR: [{ missions: { some: {} } }, { opportunities: { some: { stage: "WON" } } }],
    },
    data: { status: "CLIENT" },
  });
  return res.count > 0;
}

/** Les deux périodes [aStart, aEnd] et [bStart, bEnd] (fin vide = sans fin) se chevauchent-elles ? */
export function overlaps(aStart: Date, aEnd: Date | null, bStart: Date, bEnd: Date | null): boolean {
  return (aEnd === null || aEnd >= bStart) && (bEnd === null || bEnd >= aStart);
}

export const fmtDate = (d: Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString("fr-FR", { timeZone: "UTC" }) : "—";
