import { adzuna } from "./adzuna";
import { franceTravail } from "./france-travail";
import type { JobSource } from "./types";

export const SOURCES: JobSource[] = [franceTravail, adzuna];
export const SOURCE_LABELS: Record<string, string> = { france_travail: "France Travail", adzuna: "Adzuna" };
export type { JobSource, RawPosting } from "./types";
