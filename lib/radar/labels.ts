// French labels of the radar (shared by pages).
import type { EvidenceSource, FactType } from "@prisma/client";

export const SOURCE_LABELS: Record<EvidenceSource, string> = {
  JOB_POSTING: "Offre d'emploi", BOAMP: "BOAMP", TED: "TED", DECP: "Marché attribué (DECP)", BODACC: "BODACC", PRESS: "Presse", UPLOAD: "Document",
};
export const FACT_LABELS: Record<FactType, string> = {
  SAP_PRODUCT: "Produit SAP", PROJECT: "Projet", PARTNER: "Intégrateur", CONTRACT: "Contrat public", TRIGGER: "Événement", HIRING: "Recrutement",
};
export const PROJECT_TYPE_LABELS: Record<string, string> = {
  MIGRATION: "Migration", ROLLOUT: "Déploiement", UPGRADE: "Montée de version", RUN_AMS: "Run / TMA", CARVE_OUT: "Carve-out", GREENFIELD: "Nouvelle implémentation", OTHER: "Autre projet",
};
export const PHASE_LABELS: Record<string, string> = {
  STUDY: "Étude", TENDER: "Appel d'offres", SELECTION: "Choix", BUILD: "Réalisation", ROLLOUT: "Déploiement", HYPERCARE: "Démarrage", RUN: "Exploitation",
};
export const TRIGGER_LABELS: Record<string, string> = {
  MERGER: "Fusion", SALE: "Cession", NEW_SITE: "Nouveau site", LEADERSHIP_CHANGE: "Changement de direction", RESTRUCTURING: "Restructuration", OTHER: "Autre",
};

/** One-line summary of a fact (chips, lists). */
export function factLine(type: FactType, d: Record<string, unknown>): string {
  const eur = (n: unknown) => (typeof n === "number" ? `${Math.round(n).toLocaleString("fr-FR")} €` : null);
  switch (type) {
    case "SAP_PRODUCT": return [d.product, d.version].filter(Boolean).join(" ");
    case "PROJECT": return [PROJECT_TYPE_LABELS[String(d.projectType)] ?? d.projectType, d.phase ? `· ${PHASE_LABELS[String(d.phase)] ?? d.phase}` : null, d.startDate ? `· ${d.startDate}` : null].filter(Boolean).join(" ");
    case "PARTNER": return [d.partner, d.role ? `(${d.role})` : null].filter(Boolean).join(" ");
    case "CONTRACT": return [eur(d.amount), d.end ? `fin ${d.end}` : null, d.holder ? `titulaire ${d.holder}` : d.holderSiren ? `titulaire ${d.holderSiren}` : null].filter(Boolean).join(" · ");
    case "TRIGGER": return TRIGGER_LABELS[String(d.trigger)] ?? String(d.trigger);
    case "HIRING": return [d.module, d.role, d.contractType].filter(Boolean).join(" · ");
  }
}
