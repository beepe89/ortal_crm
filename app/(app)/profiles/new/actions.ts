"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hashPassword, requireRole } from "@/lib/auth";

export async function createConsultantAction(formData: FormData) {
  await requireRole("ADMIN", "MANAGER");

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  if (!name || !email || password.length < 8 || !title) {
    redirect("/profiles/new");
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) redirect("/profiles/new");

  const dailyRate = formData.get("dailyRate");
  const skills = await prisma.skill.findMany();
  const consultantSkills = skills
    .filter((s) => formData.get(`skill-${s.id}`) === "on")
    .map((s) => ({
      skillId: s.id,
      level: Math.min(5, Math.max(1, Number(formData.get(`level-${s.id}`)) || 3)),
    }));

  const consultant = await prisma.consultant.create({
    data: {
      title,
      seniority: String(formData.get("seniority")) as never,
      location: String(formData.get("location") ?? "") || null,
      phone: String(formData.get("phone") ?? "") || null,
      dailyRate: dailyRate ? Number(dailyRate) : null,
      skills: { create: consultantSkills },
      user: {
        create: {
          name,
          email,
          passwordHash: hashPassword(password),
          role: String(formData.get("role")) as never,
        },
      },
    },
  });

  redirect(`/profiles/${consultant.id}`);
}
