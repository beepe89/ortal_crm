// Common shapes of the radar collectors (WO-008).
import type { EvidenceSource, FactType, RadarSource } from "@prisma/client";

export type RawEvidence = {
  source: EvidenceSource;
  externalId: string;
  url: string | null;
  title: string;
  publishedAt: Date;
  rawText: string;
  licence: string;
  companyName: string | null;
  siren: string | null;
  jobPostingId?: string;
  /** Facts read from structured fields (DECP contract, F5 job reading): no LLM call for these sources. */
  facts?: StructuredFact[];
};

export type StructuredFact = { type: FactType; data: Record<string, unknown>; quote: string; confidence: number; observedAt?: Date };

export type CollectContext = {
  now: Date;
  demo: boolean; // fixtures instead of the network
  /** SIRENs of accounts with at least one SAP fact (BODACC is queried only for those). */
  radarSirens: () => Promise<string[]>;
};

export interface Collector {
  kind: EvidenceSource;
  collect(source: Pick<RadarSource, "config" | "label">, since: Date, ctx: CollectContext): Promise<RawEvidence[]>;
}

export const LICENCES = {
  ETALAB: "Licence Ouverte / Open Licence 2.0 (Etalab)",
  TED: "TED — réutilisation libre avec mention de la source (décision 2011/833/UE)",
  ADZUNA: "Adzuna API — conditions d'utilisation de l'API",
  FRANCE_TRAVAIL: "France Travail — API Offres d'emploi (Licence Ouverte)",
  PRESS: "Flux RSS public de l'éditeur — titre, lien et résumé",
  UPLOAD: "Document fourni par un utilisateur",
} as const;
