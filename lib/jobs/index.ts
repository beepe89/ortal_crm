// Registry of scheduled jobs (spec "Worker service"); schedules are in Europe/Paris.
import { cleanupExpiredFiles } from "@/lib/files";
import { runCompliance } from "@/lib/jobs/compliance";
import { runReminders } from "@/lib/jobs/reminders";
import type { JobFn } from "@/lib/jobs/run";

export const JOBS: Record<string, { label: string; cron: string; fn: JobFn }> = {
  reminders: { label: "Relances des comptes rendus", cron: "0 7 * * *", fn: runReminders },
  compliance: { label: "Échéances de conformité", cron: "30 7 * * *", fn: runCompliance },
  cleanup: { label: "Nettoyage des fichiers", cron: "0 2 * * *", fn: async (now) => cleanupExpiredFiles(now) },
};
export const JOB_TIMEZONE = "Europe/Paris";
