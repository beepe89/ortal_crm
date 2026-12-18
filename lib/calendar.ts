// Calendrier des comptes rendus d'activité : mois, jours ouvrés et jours fériés français.
// Toutes les dates sont des jours « purs » à minuit UTC, comme les colonnes @db.Date.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Jour à minuit UTC. `month0` va de 0 (janvier) à 11. */
export const utcDay = (year: number, month0: number, day: number) => new Date(Date.UTC(year, month0, day));

/** "AAAA-MM-JJ" d'une date UTC. */
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** Ramène une date quelconque au jour UTC (heure supprimée). */
export const toDay = (d: Date) => utcDay(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);

/** Premier jour du mois de `d`. */
export const monthOf = (d: Date) => utcDay(d.getUTCFullYear(), d.getUTCMonth(), 1);

/** "2027-01" → 1er janvier 2027 ; renvoie null si le format est invalide. */
export function parseMonth(raw: string | undefined | null): Date | null {
  const m = /^(\d{4})-(\d{2})$/.exec(raw ?? "");
  if (!m) return null;
  const month0 = Number(m[2]) - 1;
  if (month0 < 0 || month0 > 11) return null;
  return utcDay(Number(m[1]), month0, 1);
}

/** 1er janvier 2027 → "2027-01". */
export const formatMonth = (month: Date) => isoDate(month).slice(0, 7);

/** "janvier 2027". */
export const monthLabel = (month: Date) =>
  month.toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

export const shiftMonth = (month: Date, n: number) => utcDay(month.getUTCFullYear(), month.getUTCMonth() + n, 1);

/** Tous les jours du mois. */
export function daysOfMonth(month: Date): Date[] {
  const first = monthOf(month);
  const next = shiftMonth(first, 1);
  const days: Date[] = [];
  for (let d = first; d < next; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Dimanche de Pâques (algorithme grégorien anonyme, dit de Meeus/Jones/Butcher). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = mars, 4 = avril
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utcDay(year, month - 1, day);
}

/** Jours fériés légaux en France métropolitaine (hors Alsace-Moselle) : "AAAA-MM-JJ" → libellé. */
export function frenchHolidays(year: number): Map<string, string> {
  const easter = easterSunday(year);
  const list: [Date, string][] = [
    [utcDay(year, 0, 1), "Jour de l'an"],
    [addDays(easter, 1), "Lundi de Pâques"],
    [utcDay(year, 4, 1), "Fête du Travail"],
    [utcDay(year, 4, 8), "Victoire 1945"],
    [addDays(easter, 39), "Ascension"],
    [addDays(easter, 50), "Lundi de Pentecôte"],
    [utcDay(year, 6, 14), "Fête nationale"],
    [utcDay(year, 7, 15), "Assomption"],
    [utcDay(year, 10, 1), "Toussaint"],
    [utcDay(year, 10, 11), "Armistice 1918"],
    [utcDay(year, 11, 25), "Noël"],
  ];
  return new Map(list.map(([d, name]) => [isoDate(d), name]));
}

const holidayCache = new Map<number, Map<string, string>>();
const holidaysOf = (year: number) => {
  let h = holidayCache.get(year);
  if (!h) holidayCache.set(year, (h = frenchHolidays(year)));
  return h;
};

/** Libellé du jour férié, ou null. */
export const holidayName = (d: Date) => holidaysOf(d.getUTCFullYear()).get(isoDate(d)) ?? null;

export const isWeekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** Jour ouvré : du lundi au vendredi, hors jours fériés. */
export const isWorkingDay = (d: Date) => !isWeekend(d) && holidayName(d) === null;

export const workingDaysOfMonth = (month: Date) => daysOfMonth(month).filter(isWorkingDay);
