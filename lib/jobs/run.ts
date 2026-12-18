// Job runner (spec "Worker service"): each run takes a Postgres advisory lock (so a restart or a
// double trigger cannot run a job twice at once) and is recorded in JobRun with its stats.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type JobStats = Record<string, number | string | string[]>;
export type JobFn = (now: Date) => Promise<JobStats>;

// constant lock key per job (any stable 32-bit integer)
const LOCK: Record<string, number> = { reminders: 41001, compliance: 41002, cleanup: 41003, market_watch: 41004, digest: 41005, radar_collect: 41006, radar_watch: 41007, lead_auto: 41008, radar_refit: 41009, radar_gdelt: 41010 };

export async function runJob(job: string, fn: JobFn, opts: { now?: Date; trigger?: "schedule" | "manual" } = {}) {
  const now = opts.now ?? new Date();
  const run = await prisma.jobRun.create({ data: { job, trigger: opts.trigger ?? "schedule", status: "RUNNING" } });
  try {
    // the transaction keeps one connection holding the lock for the whole run
    const result = await prisma.$transaction(
      async (tx) => {
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${LOCK[job] ?? 41999}::int) AS locked`;
        if (!locked) return null;
        return fn(now);
      },
      { timeout: 15 * 60_000, maxWait: 10_000 },
    );
    return prisma.jobRun.update({
      where: { id: run.id },
      data: result === null
        ? { status: "SKIPPED", finishedAt: new Date(), error: "Une autre exécution est en cours." }
        : { status: "OK", finishedAt: new Date(), stats: result as Prisma.InputJsonValue },
    });
  } catch (e) {
    return prisma.jobRun.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date(), error: e instanceof Error ? e.message.slice(0, 2000) : String(e) },
    });
  }
}
