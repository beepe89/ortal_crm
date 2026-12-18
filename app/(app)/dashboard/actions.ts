"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { remindNow } from "@/lib/jobs/reminders";

/** "Relancer maintenant": reminds now the consultants who still owe this month's report, except those already reminded today. */
export async function remindNowAction() {
  const user = await requireRole("ADMIN");
  const stats = await remindNow(new Date(), user.id);
  await audit(user.id, "activity.remind_now", { type: "ActivityReport", id: "-" }, stats);
  revalidatePath("/dashboard");
  redirect(`/dashboard?reminded=${stats.sent}&skipped=${stats.skipped}`);
}
