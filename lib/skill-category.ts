/** Category given to skills created from an import when no category is known. */
export const UNCLASSIFIED = "À classer";

/** A category name from a suggestion: an existing category (case-insensitive), else "À classer". */
export function pickCategory(suggested: string | null | undefined, categories: string[]): string {
  const s = suggested?.trim().toLowerCase();
  if (!s) return UNCLASSIFIED;
  return categories.find((c) => c.toLowerCase() === s && c !== UNCLASSIFIED) ?? UNCLASSIFIED;
}
