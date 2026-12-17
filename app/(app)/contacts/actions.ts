"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { withError } from "@/lib/forms";
import { CONTACT_ROLES, isIn } from "@/lib/crm";

type Kind = "opportunity" | "mission";
const path = (kind: Kind, id: string) => (kind === "opportunity" ? `/opportunities/${id}` : `/missions/${id}`);

async function entityAccount(kind: Kind, id: string): Promise<string | null> {
  const e =
    kind === "opportunity"
      ? await prisma.opportunity.findUnique({ where: { id }, select: { accountId: true } })
      : await prisma.mission.findUnique({ where: { id }, select: { accountId: true } });
  return e?.accountId ?? null;
}

export async function linkContactAction(fd: FormData) {
  await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const kind = String(fd.get("kind")) as Kind;
  const id = String(fd.get("entityId") ?? "");
  const contactId = String(fd.get("contactId") ?? "");
  const role = String(fd.get("role") ?? "");
  if (kind !== "opportunity" && kind !== "mission") redirect("/dashboard");
  const fail = (m: string): never => redirect(withError(path(kind, id), m));

  const accountId = await entityAccount(kind, id);
  if (!accountId) redirect("/dashboard");
  if (!isIn(CONTACT_ROLES, role)) return fail("Choisissez le rôle du contact.");
  // seul un contact du compte concerné, encore en poste, peut être associé
  const contact = await prisma.contact.findFirst({ where: { id: contactId, accountId, active: true } });
  if (!contact) return fail("Choisissez un contact actif de ce compte.");

  if (kind === "opportunity") {
    await prisma.opportunityContact.upsert({
      where: { opportunityId_contactId: { opportunityId: id, contactId } },
      create: { opportunityId: id, contactId, role },
      update: { role },
    });
  } else {
    await prisma.missionContact.upsert({
      where: { missionId_contactId: { missionId: id, contactId } },
      create: { missionId: id, contactId, role },
      update: { role },
    });
  }
  revalidatePath(path(kind, id));
}

export async function unlinkContactAction(fd: FormData) {
  await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const kind = String(fd.get("kind")) as Kind;
  const id = String(fd.get("entityId") ?? "");
  const contactId = String(fd.get("contactId") ?? "");
  if (kind === "opportunity") {
    await prisma.opportunityContact.deleteMany({ where: { opportunityId: id, contactId } });
  } else if (kind === "mission") {
    await prisma.missionContact.deleteMany({ where: { missionId: id, contactId } });
  }
  revalidatePath(path(kind, id));
}
