"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { JOBS } from "@/lib/jobs";
import { runJob } from "@/lib/jobs/run";

/** "Lancer maintenant": runs the job in the app process, under the same lock as the worker. */
export async function runJobNowAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const job = String(fd.get("job") ?? "");
  if (!JOBS[job]) redirect("/admin/jobs");
  const run = await runJob(job, JOBS[job].fn, { trigger: "manual" });
  await audit(user.id, "job.run", { type: "JobRun", id: run.id }, { job, status: run.status });
  revalidatePath("/admin/jobs");
  redirect(`/admin/jobs?job=${job}&ran=${run.id}`);
}
