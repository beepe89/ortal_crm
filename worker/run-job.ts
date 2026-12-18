// Runs one job once, at an optional date: `tsx worker/run-job.ts reminders [--now 2027-01-22T07:00:00+01:00]`.
// Used to replay a job at a fixed date (tests, support); same lock and JobRun as the scheduled run.
import { JOBS } from "@/lib/jobs";
import { runJob } from "@/lib/jobs/run";
import { prisma } from "@/lib/prisma";

const [job, flag, value] = process.argv.slice(2);
if (!job || !JOBS[job]) {
  console.error(`usage: run-job <${Object.keys(JOBS).join("|")}> [--now ISO-date]`);
  process.exit(2);
}
const now = flag === "--now" && value ? new Date(value) : new Date();
runJob(job, JOBS[job].fn, { now, trigger: "manual" })
  .then((run) => {
    console.log(JSON.stringify({ job, now: now.toISOString(), status: run.status, stats: run.stats, error: run.error }));
    process.exitCode = run.status === "OK" ? 0 : 1;
  })
  .finally(() => prisma.$disconnect());
