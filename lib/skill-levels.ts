/** Skill level scale (consultant skills, opportunity requirements, CV and job-offer readings). */
export const SKILL_LEVELS = [
  { value: 1, label: "Junior", years: "moins de 2 ans" },
  { value: 2, label: "Confirmé", years: "2 à 5 ans" },
  { value: 3, label: "Senior", years: "5 à 10 ans" },
  { value: 4, label: "Expert", years: "plus de 10 ans" },
] as const;

export const MIN_SKILL_LEVEL = 1;
export const MAX_SKILL_LEVEL = 4;
/** Level preselected in forms. */
export const DEFAULT_SKILL_LEVEL = 2;

export function skillLevelLabel(level: number): string {
  return SKILL_LEVELS.find((l) => l.value === level)?.label ?? `Niveau ${level}`;
}

/** Level from a form value, clamped to the scale; default when missing or invalid. */
export function parseSkillLevel(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(MAX_SKILL_LEVEL, Math.max(MIN_SKILL_LEVEL, n)) : DEFAULT_SKILL_LEVEL;
}

/** Level from years of practice: <2 Junior, 2–5 Confirmé, 5–10 Senior, >10 Expert; unknown → Junior. */
export function levelFromYears(years: number | null): number {
  if (years === null || Number.isNaN(years) || years < 2) return 1;
  if (years < 5) return 2;
  if (years <= 10) return 3;
  return 4;
}
