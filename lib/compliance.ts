// Supplier compliance (spec F4, duty of vigilance). Pure functions; dates are UTC days.
import type { ComplianceDocType } from "@prisma/client";

export const DOC_TYPE_LABELS: Record<ComplianceDocType, string> = {
  URSSAF_VIGILANCE: "Attestation de vigilance URSSAF",
  REGISTRATION_PROOF: "Extrait Kbis / immatriculation",
  RC_PRO_INSURANCE: "Assurance RC Pro",
  FRAMEWORK_CONTRACT: "Contrat-cadre signé",
  OTHER: "Autre document",
};
export const DOC_TYPES = Object.keys(DOC_TYPE_LABELS) as ComplianceDocType[];

export type DocState = "valid" | "expiring" | "expired";
export type ComplianceState = "none" | "ok" | "warning" | "blocking";

const DAY = 24 * 60 * 60 * 1000;
const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** The vigilance certificate is valid six months from its issue date. */
export function vigilanceExpiry(issuedAt: Date): Date {
  return new Date(Date.UTC(issuedAt.getUTCFullYear(), issuedAt.getUTCMonth() + 6, issuedAt.getUTCDate()));
}

/** Expired on its expiry date; expiring within the 30 days before it; valid otherwise (or with no expiry). */
export function docState(doc: { expiresAt: Date | null }, today: Date): DocState {
  if (!doc.expiresAt) return "valid";
  const left = (day(doc.expiresAt) - day(today)) / DAY;
  if (left <= 0) return "expired";
  if (left <= 30) return "expiring";
  return "valid";
}

export const daysLeft = (doc: { expiresAt: Date | null }, today: Date) =>
  doc.expiresAt ? Math.round((day(doc.expiresAt) - day(today)) / DAY) : null;

/**
 * Overall status of a freelance supplier, from the documents actually filed: none required (compliance
 * is tracked, not enforced). "none" without documents, red when one in force has expired, orange when
 * one expires within 30 days, green otherwise.
 */
export function supplierCompliance(docs: { type: ComplianceDocType; expiresAt: Date | null }[], today: Date): ComplianceState {
  if (docs.length === 0) return "none";
  // for each type, the document that expires last is the one in force (OTHER documents count one by one)
  const inForce = new Map<string, { expiresAt: Date | null }>();
  docs.forEach((d, i) => {
    const key = d.type === "OTHER" ? `OTHER:${i}` : d.type;
    const cur = inForce.get(key);
    const later = (a: Date | null, b: Date | null) => a === null || (b !== null && a > b);
    if (!cur || later(d.expiresAt, cur.expiresAt)) inForce.set(key, d);
  });
  const states = [...inForce.values()].map((d) => docState(d, today));
  if (states.includes("expired")) return "blocking";
  if (states.includes("expiring")) return "warning";
  return "ok";
}

export const COMPLIANCE_LABELS: Record<ComplianceState, string> = {
  none: "Aucun document de conformité",
  ok: "Conformité à jour",
  warning: "Document à renouveler",
  blocking: "Document expiré",
};
export const COMPLIANCE_CHIP: Record<ComplianceState, string> = {
  none: "",
  ok: "chip--success",
  warning: "chip--warning",
  blocking: "chip--danger",
};
