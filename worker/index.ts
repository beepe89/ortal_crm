// Worker process: runs the scheduled jobs outside the Next.js process (spec "Worker service").
import cron from "node-cron";
import { JOBS, JOB_TIMEZONE } from "@/lib/jobs";
import { runJob } from "@/lib/jobs/run";

for (const [name, job] of Object.entries(JOBS)) {
  cron.schedule(
    job.cron,
    async () => {
      const run = await runJob(name, job.fn);
      console.log(`[worker] ${name}: ${run.status}`, run.stats ?? run.error ?? "");
    },
    { timezone: JOB_TIMEZONE },
  );
  console.log(`[worker] ${name} scheduled "${job.cron}" (${JOB_TIMEZONE}) — ${job.label}`);
}
console.log("[worker] started");
