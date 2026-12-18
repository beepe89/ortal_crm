// SAP product names in free text → canonical names (facts, picture, filters).
const PRODUCTS: [RegExp, string][] = [
  [/S\/?4\s?HANA|S4HANA|\bS\/4\b/i, "S/4HANA"],
  [/\bECC\s?6?(?:\.0)?\b|\bR\/3\b|SAP ERP 6/i, "ECC"],
  [/BW\/4HANA/i, "BW/4HANA"],
  [/\bBW\b|Business Warehouse/i, "BW"],
  [/Business\s?Objects?|\bSAP\s?BO\b|\bBO\s?BI\b/i, "BusinessObjects"],
  [/SuccessFactors/i, "SuccessFactors"],
  [/\bAriba\b/i, "Ariba"],
  [/\bConcur\b/i, "Concur"],
  [/\bBTP\b|Business Technology Platform/i, "BTP"],
  [/\bFiori\b/i, "Fiori"],
  [/\bMDG\b|Master Data Governance/i, "MDG"],
  [/\bEWM\b|Extended Warehouse/i, "EWM"],
  [/\bIBP\b|Integrated Business Planning/i, "IBP"],
  [/\bCCM\b|Customer Communication/i, "CCM"],
  [/\bTPM\b|Trade Promotion/i, "TPM"],
  [/\bBFC\b|Financial Consolidation/i, "BFC"],
  [/\bPI\/?PO\b|Process Orchestration/i, "PI/PO"],
  [/\bHANA\b/i, "HANA"],
];

export function canonicalProduct(name: string): string {
  return PRODUCTS.find(([re]) => re.test(name))?.[1] ?? name.trim().replace(/^SAP\s+/i, "");
}

/** SAP products named in a text (only when SAP is mentioned as software). */
export function productsIn(text: string): string[] {
  if (!/\bSAP\b|S\/?4\s?HANA|SuccessFactors|Ariba|Concur/i.test(text)) return [];
  const found = new Set<string>();
  for (const [re, name] of PRODUCTS) if (re.test(text) && !(name === "HANA" && found.has("S/4HANA")) && !(name === "BW" && found.has("BW/4HANA"))) found.add(name);
  return [...found];
}
