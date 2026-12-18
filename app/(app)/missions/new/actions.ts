"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { withError } from "@/lib/forms";
import { promoteAccountIfClient } from "@/lib/crm";
import { readMissionForm } from "@/lib/missions";

export async function createMissionAction(formData: FormData) {
  const user = await requireRole("ADMIN", "MANAGER");
  const data = await readMissionForm(formData);
  if (typeof data === "string") redirect(withError("/missions/new", data));

  const mission = await prisma.$transaction(async (tx) => {
    const m = await tx.mission.create({ data });
    await audit(user.id, "mission.create", { type: "Mission", id: m.id }, { title: m.title, status: m.status }, tx);
    await promoteAccountIfClient(tx, m.accountId); // une mission fait du compte un client
    return m;
  });

  redirect(`/missions/${mission.id}`);
}
