// Fact checks (WO-008 §4): a fact must quote the evidence text, and carry what its type needs. Pure, tested.
import type { FactType } from "@prisma/client";
import type { RawFact } from "@/lib/llm/prompts/radar-facts";
import { canonicalProduct } from "@/lib/radar/products";

/** Whitespace, case and typographic quotes ignored. */
export const normaliseText = (s: string) =>
  s.normalize("NFC").replace(/[’‘`´]/g, "'").replace(/[«»“”]/g, '"').replace(/[  ]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

export const quoteFound = (quote: string, text: string) => {
  const q = normaliseText(quote).replace(/^["'«\s]+|["'»\s.…]+$/g, "");
  return q.length >= 3 && normaliseText(text).includes(q);
};

const isoish = (v: string | null) => (v && /^\d{4}-\d{2}(-\d{2})?$/.test(v) ? v : null);

/** Typed payload of a fact, or null when its type's required field is missing. */
export function factData(f: RawFact): Record<string, unknown> | null {
  switch (f.type) {
    case "SAP_PRODUCT": return f.product ? { product: canonicalProduct(f.product), version: f.version } : null;
    case "PROJECT": return f.projectType ? { projectType: f.projectType, phase: f.phase, startDate: isoish(f.startDate), endDate: isoish(f.endDate) } : null;
    case "PARTNER": return f.partner ? { partner: f.partner.trim(), role: f.partnerRole } : null;
    case "CONTRACT": return f.amount !== null || f.holder || f.durationMonths !== null ? { amount: f.amount, start: isoish(f.startDate), end: isoish(f.endDate), durationMonths: f.durationMonths, holder: f.holder, holderSiren: null, public: true } : null;
    case "TRIGGER": return f.trigger ? { trigger: f.trigger } : null;
    case "HIRING": return f.role || f.module ? { role: f.role, module: f.module, contractType: f.contractType } : null;
  }
}

export type CheckedFact = { type: FactType; data: Record<string, unknown>; quote: string; confidence: number };

/** Keeps the facts whose quote is in the text and whose payload is complete; counts the others. */
export function checkFacts(facts: RawFact[], text: string): { kept: CheckedFact[]; dropped: number } {
  const kept: CheckedFact[] = [];
  let dropped = 0;
  for (const f of facts) {
    const data = factData(f);
    if (!data || !quoteFound(f.quote, text)) { dropped += 1; continue; }
    kept.push({ type: f.type, data, quote: f.quote.trim().slice(0, 500), confidence: Math.min(1, Math.max(0, Number.isFinite(f.confidence) ? f.confidence : 0.5)) });
  }
  return { kept, dropped };
}
