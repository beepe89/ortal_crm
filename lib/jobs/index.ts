// Registry of scheduled jobs (spec "Worker service"); schedules are in Europe/Paris.
import { cleanupExpiredFiles } from "@/lib/files";
import { runCompliance } from "@/lib/jobs/compliance";
import { runReminders } from "@/lib/jobs/reminders";
import type { JobFn } from "@/lib/jobs/run";
import { purgePostings, runMarketWatch } from "@/lib/market/pipeline";
import { runDigest } from "@/lib/market/digest";
import { purgeEvidenceText, runRadarCollect } from "@/lib/radar/collect";
import { runRadarWatch } from "@/lib/radar/watch";
import { runLeadAuto } from "@/lib/agent/lead";
import { runRadarRefit } from "@/lib/radar/refit";

export const JOBS: Record<string, { label: string; cron: string; fn: JobFn }> = {
  reminders: { label: "Relances des comptes rendus", cron: "0 7 * * *", fn: runReminders },
  compliance: { label: "Échéances de conformité", cron: "30 7 * * *", fn: runCompliance },
  cleanup: {
    label: "Nettoyage des fichiers et des offres",
    cron: "0 2 * * *",
    fn: async (now) => ({ ...(await cleanupExpiredFiles(now)), postingsPurged: await purgePostings(now), evidenceTextPurged: await purgeEvidenceText(now) }),
  },
  market_watch: { label: "Veille marché SAP", cron: "0 6 * * *", fn: runMarketWatch },
  digest: { label: "Synthèse hebdomadaire des signaux", cron: "0 8 * * 1", fn: runDigest },
  radar_collect: { label: "Radar SAP : collecte et lecture des sources", cron: "30 5 * * *", fn: runRadarCollect },
  radar_watch: { label: "Radar SAP : alertes des comptes suivis", cron: "15 7 * * *", fn: runRadarWatch },
  radar_refit: { label: "Radar SAP : réapprentissage mensuel des poids", cron: "0 4 1 * *", fn: runRadarRefit },
  lead_auto: { label: "Dossiers de prospection automatiques (chaleur ≥ 75)", cron: "30 6 * * *", fn: runLeadAuto },
};
export const JOB_TIMEZONE = "Europe/Paris";
