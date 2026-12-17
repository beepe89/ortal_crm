// Lecture des champs de formulaire. Les valeurs invalides donnent `undefined` (≠ null = champ vide),
// pour que l'action puisse refuser proprement au lieu de laisser la base rejeter la requête.

/** "AAAA-MM-JJ" → Date à minuit UTC ; "" → null ; autre → undefined. */
export function dateField(fd: FormData, name: string): Date | null | undefined {
  const raw = String(fd.get(name) ?? "").trim();
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
  const d = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** Nombre dans [min, max] ; "" → null ; hors bornes ou illisible → undefined. */
export function numField(fd: FormData, name: string, min = -Infinity, max = Infinity): number | null | undefined {
  const raw = String(fd.get(name) ?? "").trim().replace(",", ".");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return n;
}

export const withError = (path: string, error: string) =>
  `${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(error)}`;
