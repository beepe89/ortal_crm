"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { withError } from "@/lib/forms";
import { STAGES, isIn, promoteAccountIfClient } from "@/lib/crm";

export async function updateStageAction(fd: FormData) {
  await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const id = String(fd.get("opportunityId") ?? "");
  const stage = String(fd.get("stage") ?? "");
  if (!isIn(STAGES, stage)) redirect(withError(`/opportunities/${id}`, "Étape inconnue."));
  await prisma.$transaction(async (tx) => {
    const o = await tx.opportunity.update({ where: { id }, data: { stage } });
    await promoteAccountIfClient(tx, o.accountId); // gagnée => le compte devient client
  });
  revalidatePath(`/opportunities/${id}`);
}
