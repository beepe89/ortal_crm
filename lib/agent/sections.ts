// The nine sections of a lead file (WO-010 §3) and the sourcing rule. Pure, tested.

export const OPT_OUT =
  "Ce message vous est adressé à titre professionnel, au titre de l'intérêt légitime d'Ortal Consulting ; pour ne plus recevoir nos messages, répondez simplement « STOP ».";

export const SECTIONS = [
  { key: "summary", title: "Résumé", sourced: true, help: "Cinq lignes : qui, quel SAP, quel besoin, pourquoi maintenant, notre angle." },
  { key: "picture", title: "Portrait SAP et chronologie", sourced: true, help: "Base installée, projet en cours, intégrateurs, contrats, chronologie datée." },
  { key: "need", title: "Hypothèse de besoin", sourced: true, help: "Quoi, quand, pourquoi maintenant, avec un niveau de confiance." },
  { key: "angle", title: "Notre angle", sourced: true, help: "Deux ou trois consultants avec leur disponibilité, missions comparables du CRM." },
  { key: "contacts", title: "Qui approcher", sourced: true, help: "Rôles ; contacts du CRM ; un nom seulement s'il figure dans une source professionnelle publique, avec cette source." },
  { key: "competition", title: "Concurrence et intégrateurs", sourced: true, help: "Intégrateurs en place, titulaires de marchés, concurrents connus." },
  { key: "questions", title: "Questions de qualification", sourced: false, help: "Cinq à huit questions à poser au premier échange." },
  { key: "plan", title: "Plan d'approche en trois étapes", sourced: false, help: "Trois étapes datées, chacune avec son objectif." },
  { key: "drafts", title: "Brouillons de messages", sourced: false, help: "Un e-mail court et une note courte, en français, citant un élément réel, terminés par la phrase d'information et d'opposition." },
] as const;
export type SectionKey = (typeof SECTIONS)[number]["key"];
export const SECTION_KEYS = SECTIONS.map((s) => s.key) as SectionKey[];

export type Section = {
  title: string;
  content: string;
  sources: string[]; // evidence ids cited
  issues: string[]; // what the validator found
  validatedAt?: string | null;
  validatedById?: string | null;
  editedAt?: string | null;
};
export type Sections = Partial<Record<SectionKey, Section>>;

const MARKER = /\[(#[a-z0-9]+|crm|équipe|equipe|hypothèse|hypothese)\]/gi;

/** Sentences of a section's text: lines, then sentence ends; headings and labels are not sentences. */
export function sentencesOf(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter((l) => l && !/^#/.test(l) && !/:$/.test(l))
    .flatMap((l) => l.split(/(?<=[.!?…»])\s+(?=[\p{Lu}«"(\d])/u))
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 4);
}

export const citedEvidence = (content: string) => [...new Set([...content.matchAll(/\[#([a-z0-9]+)\]/gi)].map((m) => m[1]))];

/**
 * Problems of a section, empty when valid: a factual sentence with no source or « hypothèse » tag, an evidence id
 * that does not belong to the account, a draft without a real evidence or without the opt-out sentence.
 */
export function validateSection(key: SectionKey, content: string, knownEvidence: Set<string>): string[] {
  const issues: string[] = [];
  const def = SECTIONS.find((s) => s.key === key)!;
  if (!content.trim()) return ["Section vide."];
  for (const id of citedEvidence(content)) if (!knownEvidence.has(id)) issues.push(`Source inconnue : #${id}.`);
  if (def.sourced) {
    const bare = sentencesOf(content).filter((s) => !s.match(MARKER));
    for (const s of bare.slice(0, 5)) issues.push(`Phrase sans source ni « hypothèse » : « ${s.slice(0, 120)} »`);
    if (bare.length > 5) issues.push(`… et ${bare.length - 5} autre(s).`);
  }
  if (key === "drafts" && !/aucun brouillon/i.test(content)) {
    if (!citedEvidence(content).length) issues.push("Les brouillons doivent citer au moins un élément réel ([#id]).");
    if (!content.includes("STOP")) issues.push("Chaque brouillon doit se terminer par la phrase d'information et d'opposition.");
  }
  return issues;
}

/** Text without the markers (for copying a draft). */
export const stripMarkers = (s: string) => s.replace(MARKER, "").replace(/[ \t]+([.,;:])/g, "$1").replace(/[ \t]{2,}/g, " ");
