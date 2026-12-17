// Toutes les dates de semaine sont manipulées en UTC (minuit UTC) pour être
// indépendantes du fuseau du serveur et cohérentes avec toISOString().
export function mondayOf(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const diff = (d.getUTCDay() + 6) % 7; // jours depuis lundi
  d.setUTCDate(d.getUTCDate() - diff);
  return d;
}

export function parseWeekStart(raw: string | undefined): Date {
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const parsed = new Date(`${raw}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) return mondayOf(parsed);
  }
  return mondayOf(new Date());
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export function formatWeekLabel(weekStart: Date): string {
  const end = addDays(weekStart, 6);
  const fmt = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC" });
  return `Semaine du ${fmt(weekStart)} au ${fmt(end)}`;
}
