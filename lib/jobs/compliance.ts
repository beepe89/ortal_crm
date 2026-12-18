// Compliance reminders (WO-003 §5): the consultant 30 and 7 days before a document expires, every
// ADMIN on the day it lapses. Only the document in force for each type counts (a renewed one stops them).
import { prisma } from "@/lib/prisma";
import { appUrl, notify } from "@/lib/notify";
import { DOC_TYPE_LABELS, daysLeft } from "@/lib/compliance";
import type { JobStats } from "@/lib/jobs/run";
import { parisDay } from "@/lib/jobs/schedule";

export async function runCompliance(now: Date): Promise<JobStats> {
  const today = parisDay(now);
  const stats = { checked: 0, sent: 0, duplicates: 0, failed: 0 };
  const docs = await prisma.complianceDocument.findMany({
    where: { expiresAt: { not: null } },
    include: { supplier: { include: { consultant: { include: { user: true } }, documents: { select: { id: true, type: true, expiresAt: true } } } } },
  });
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", active: true } });
  for (const d of docs) {
    // superseded by a newer document of the same type
    if (d.type !== "OTHER" && d.supplier.documents.some((o) => o.id !== d.id && o.type === d.type && o.expiresAt && d.expiresAt && o.expiresAt > d.expiresAt)) continue;
    const consultant = d.supplier.consultant;
    if (!consultant.active || consultant.contractType !== "FREELANCE") continue;
    stats.checked += 1;
    const left = daysLeft(d, today)!;
    const label = DOC_TYPE_LABELS[d.type];
    const link = appUrl(`/profiles/${consultant.id}#conformite`);
    const record = (r: "sent" | "duplicate" | "failed") => {
      if (r === "sent") stats.sent += 1;
      else if (r === "duplicate") stats.duplicates += 1;
      else stats.failed += 1;
    };
    // thresholds are windows, so a day missed by the worker still sends once
    const threshold = left <= 0 ? null : left <= 7 ? "d-7" : left <= 30 ? "d-30" : null;
    if (threshold && consultant.user.active) {
      record(await notify({
        userId: consultant.user.id, to: consultant.user.email, type: `compliance.expiring.${threshold}`,
        dedupKey: `compliance.expiring.${threshold}:${d.id}`, payload: { documentId: d.id, daysLeft: left },
        message: {
          subject: `${label} : expire dans ${left} jour${left > 1 ? "s" : ""}`,
          text: [`Bonjour ${consultant.user.name.split(" ")[0]},`, "", `Ton document « ${label} » expire le ${d.expiresAt!.toLocaleDateString("fr-FR", { timeZone: "UTC" })}.`, "Dépose le nouveau document sur ta fiche :", link, "", "Ortal CRM"].join("\n"),
        },
      }));
    }
    if (left <= 0) {
      for (const a of admins) {
        record(await notify({
          userId: a.id, to: a.email, type: "compliance.lapsed",
          dedupKey: `compliance.lapsed:${d.id}:${a.id}`, payload: { documentId: d.id, consultantId: consultant.id },
          message: {
            subject: `${consultant.user.name} : ${label} expiré`,
            text: [`Le document « ${label} » de ${consultant.user.name} a expiré le ${d.expiresAt!.toLocaleDateString("fr-FR", { timeZone: "UTC" })}.`, link].join("\n"),
          },
        }));
      }
    }
  }
  return stats;
}
