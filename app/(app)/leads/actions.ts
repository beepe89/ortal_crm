"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { convertLeadFile, discardLeadFile, editSection, LeadError, startLeadFile, validateLeadSection } from "@/lib/agent/lead";
import { SECTION_KEYS, type SectionKey } from "@/lib/agent/sections";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const key = (fd: FormData) => {
  const k = s(fd, "key") as SectionKey;
  if (!SECTION_KEYS.includes(k)) throw new LeadError("Section inconnue.");
  return k;
};
const back = (id: string, q: string, anchor = "") => redirect(`/leads/${id}?${q}${anchor ? `#${anchor}` : ""}`);

export async function startLeadAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const accountId = s(fd, "accountId");
  let id: string;
  try {
    id = (await startLeadFile(accountId, user.id)).id;
  } catch (e) {
    if (e instanceof LeadError) redirect(`/accounts/${accountId}?tab=radar&error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  redirect(`/leads/${id}`);
}

export async function editSectionAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const id = s(fd, "fileId");
  try {
    const k = key(fd);
    const issues = await editSection(id, k, String(fd.get("content") ?? ""), user.id);
    revalidatePath(`/leads/${id}`);
    back(id, issues.length ? `warn=${encodeURIComponent(issues[0])}` : "saved=1", `s-${k}`);
  } catch (e) {
    if (e instanceof LeadError) back(id, `error=${encodeURIComponent(e.message)}`);
    throw e;
  }
}

export async function validateSectionAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const id = s(fd, "fileId");
  try {
    const k = key(fd);
    await validateLeadSection(id, k, user.id);
    revalidatePath(`/leads/${id}`);
    back(id, "validated=1", `s-${k}`);
  } catch (e) {
    if (e instanceof LeadError) back(id, `error=${encodeURIComponent(e.message)}`);
    throw e;
  }
}

export async function convertLeadAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const id = s(fd, "fileId");
  let opp: string;
  try {
    opp = await convertLeadFile(id, user.id);
  } catch (e) {
    if (e instanceof LeadError) back(id, `error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath("/leads");
  redirect(`/opportunities/${opp}?fromLead=1`);
}

export async function discardLeadAction(fd: FormData) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const id = s(fd, "fileId");
  try {
    await discardLeadFile(id, s(fd, "reason"), user.id);
  } catch (e) {
    if (e instanceof LeadError) back(id, `error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath("/leads");
  back(id, "discarded=1");
}

// ---------------------------------------------------------------- do-not-contact list (ADMIN)
export async function addDoNotContactAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const email = s(fd, "email").toLowerCase() || null, domain = s(fd, "domain").toLowerCase().replace(/^@/, "") || null, siren = s(fd, "siren").replace(/\s/g, "") || null;
  const reason = s(fd, "reason") || "Opposition à la prospection";
  if (!email && !domain && !siren) redirect(`/admin/do-not-contact?error=${encodeURIComponent("Indique un e-mail, un domaine ou un SIREN.")}`);
  if (siren && !/^\d{9}$/.test(siren)) redirect(`/admin/do-not-contact?error=${encodeURIComponent("Le SIREN compte 9 chiffres.")}`);
  const row = await prisma.doNotContact.create({ data: { email, domain, siren, reason } });
  await audit(user.id, "dnc.add", { type: "DoNotContact", id: row.id }, { email, domain, siren });
  revalidatePath("/admin/do-not-contact");
  redirect("/admin/do-not-contact?saved=1");
}

export async function removeDoNotContactAction(fd: FormData) {
  const user = await requireRole("ADMIN");
  const id = s(fd, "id");
  await prisma.doNotContact.delete({ where: { id } });
  await audit(user.id, "dnc.remove", { type: "DoNotContact", id }, {});
  revalidatePath("/admin/do-not-contact");
  redirect("/admin/do-not-contact?saved=1");
}
