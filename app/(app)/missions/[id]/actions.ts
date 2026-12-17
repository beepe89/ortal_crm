"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

export async function updateMissionStatusAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");
  const missionId = String(formData.get("missionId"));
  await prisma.mission.update({
    where: { id: missionId },
    data: { status: String(formData.get("status")) as never },
  });
  revalidatePath(`/missions/${missionId}`);
}

export async function addStaffingAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");
  const missionId = String(formData.get("missionId"));
  const consultantId = String(formData.get("consultantId"));
  const startDate = String(formData.get("startDate"));
  if (!consultantId || !startDate) return;

  const endDate = String(formData.get("endDate") ?? "");
  const dailyRate = formData.get("dailyRate");

  await prisma.staffing.create({
    data: {
      missionId,
      consultantId,
      role: String(formData.get("role") ?? "Consultant"),
      allocation: Math.min(100, Math.max(1, Number(formData.get("allocation")) || 100)),
      startDate: new Date(startDate),
      endDate: endDate ? new Date(endDate) : null,
      dailyRate: dailyRate ? Number(dailyRate) : null,
    },
  });
  revalidatePath(`/missions/${missionId}`);
}

export async function removeStaffingAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");
  const staffingId = String(formData.get("staffingId"));
  const missionId = String(formData.get("missionId"));
  await prisma.staffing.delete({ where: { id: staffingId } });
  revalidatePath(`/missions/${missionId}`);
}
