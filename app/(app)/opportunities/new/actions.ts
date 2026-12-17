"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

export async function createOpportunityAction(formData: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");

  const title = String(formData.get("title") ?? "").trim();
  const client = String(formData.get("client") ?? "").trim();
  if (!title || !client) redirect("/opportunities/new");

  const estimatedAmount = formData.get("estimatedAmount");
  const probability = formData.get("probability");
  const expectedStart = formData.get("expectedStart");
  const durationMonths = formData.get("durationMonths");

  const skills = await prisma.skill.findMany();
  const requiredSkills = skills
    .filter((s) => formData.get(`skill-${s.id}`) === "on")
    .map((s) => ({
      skillId: s.id,
      levelRequired: Math.min(5, Math.max(1, Number(formData.get(`level-${s.id}`)) || 3)),
      headcount: Math.max(1, Number(formData.get(`headcount-${s.id}`)) || 1),
    }));

  const opportunity = await prisma.opportunity.create({
    data: {
      title,
      client,
      description: String(formData.get("description") ?? "") || null,
      stage: String(formData.get("stage")) as never,
      estimatedAmount: estimatedAmount ? Number(estimatedAmount) : null,
      probability: probability ? Number(probability) : null,
      source: String(formData.get("source") ?? "") || null,
      expectedStart: expectedStart ? new Date(String(expectedStart)) : null,
      durationMonths: durationMonths ? Number(durationMonths) : null,
      ownerId: String(formData.get("ownerId")) || user.id,
      requiredSkills: { create: requiredSkills },
    },
  });

  redirect(`/opportunities/${opportunity.id}`);
}
