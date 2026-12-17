"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

export async function createMissionAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");

  const title = String(formData.get("title") ?? "").trim();
  const client = String(formData.get("client") ?? "").trim();
  const startDate = String(formData.get("startDate") ?? "");
  if (!title || !client || !startDate) redirect("/missions/new");

  const endDate = String(formData.get("endDate") ?? "");
  const budget = formData.get("budget");
  const opportunityId = String(formData.get("opportunityId") ?? "");

  const mission = await prisma.mission.create({
    data: {
      title,
      client,
      description: String(formData.get("description") ?? "") || null,
      status: String(formData.get("status")) as never,
      startDate: new Date(startDate),
      endDate: endDate ? new Date(endDate) : null,
      budget: budget ? Number(budget) : null,
      managerId: String(formData.get("managerId")),
      opportunityId: opportunityId || null,
    },
  });

  redirect(`/missions/${mission.id}`);
}
