// SAP as software, not "sapeurs-pompiers" or "Services à la personne (SAP)" (both seen in BOAMP full-text results).
export const DEFAULT_TERMS = ["SAP", "S/4HANA", "progiciel de gestion intégré", "ERP"];

const SAP_PRODUCTS = /\b(?:S\/?4\s?HANA|HANA|ECC\s?6?|SuccessFactors|Ariba|Concur|Fiori|ABAP|BW(?:\/4HANA)?|Business\s?Objects|BO\b|BTP|PI\/PO|MDG|EWM|IBP|Hybris|R\/3|Solution Manager)/i;
const SOFTWARE_CONTEXT = /\b(?:ERP|PGI|progiciel|logiciel|licences?|maintenance|TMA|tierce maintenance|applicati(?:f|on|ve)s?|syst[eè]me d'information|SI\b|module|migration|mont[ée]e de version|int[ée]grat(?:eur|ion)|support|assistance|d[ée]ploiement|paramétrage)/i;
const NOT_SOFTWARE = /services?\s+à\s+la\s+personne\s*\(?\s*SAP\s*\)?|\bSAP\s*\(services?\s+à\s+la\s+personne/i;

/** Text speaks of SAP software: "SAP" as a word with a product or software context, and not the « services à la personne » acronym. */
export function mentionsSapSoftware(text: string): boolean {
  const cleaned = text.replace(NOT_SOFTWARE, " ");
  if (SAP_PRODUCTS.test(cleaned) && /\bSAP\b|S\/?4\s?HANA|SuccessFactors|Ariba|Concur/i.test(cleaned)) return true;
  const m = /(^|[^\p{L}])SAP([^\p{L}]|$)/u.exec(cleaned);
  return !!m && SOFTWARE_CONTEXT.test(cleaned);
}

/** Relevant evidence: SAP software, or one of the extra (non-SAP) terms such as "ERP" configured on the source. */
export function relevantText(text: string, extraTerms: string[] = []): boolean {
  if (mentionsSapSoftware(text)) return true;
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const t = fold(text);
  return extraTerms.filter((x) => !/^sap$/i.test(x)).some((x) => new RegExp(`(^|[^a-z])${fold(x).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}([^a-z]|$)`).test(t));
}

export const sirenOf = (id: string | number | null | undefined): string | null => {
  // real DECP rows sometimes carry the SIRET as a number
  const d = String(id ?? "").replace(/\s/g, "");
  return /^\d{14}$/.test(d) || /^\d{9}$/.test(d) ? d.slice(0, 9) : null;
};
