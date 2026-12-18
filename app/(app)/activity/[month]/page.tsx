import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ActivityStatus } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { daysOfMonth, formatMonth, holidayName, isWeekend, isoDate, monthLabel, parseMonth, shiftMonth } from "@/lib/calendar";
import { STATUS_LABELS, canDo, incompleteRates, loadMonthStaffings, loadReport, num, staffingCovers, toEntryInput } from "@/lib/activity";
import { resolveTarget } from "../access";
import { checkReport } from "@/lib/activity-checks";
import { ActivityReportView, type Banner, type GridDay, type GridRow } from "./ActivityGrid";

export const dynamic = "force-dynamic";

const LETTERS = ["D", "L", "M", "M", "J", "V", "S"];
const CHIP: Record<ActivityStatus, string> = {
  DRAFT: "",
  SUBMITTED: "chip--violet",
  VALIDATED: "chip--success",
  REJECTED: "chip--danger",
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// Dates : « 18 décembre » dans les phrases, « 2 déc. » dans les pieds de carte
const dayLong = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long" });
const dayShort = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" });

export default async function ActivityMonthPage({
  params,
  searchParams,
}: {
  params: Promise<{ month: string }>;
  searchParams: Promise<{ consultant?: string }>;
}) {
  const user = await requireUser();
  const { month: raw } = await params;
  const { consultant: consultantParam } = await searchParams;
  const month = parseMonth(raw);
  if (!month) notFound();

  // ?consultant= : ADMIN uniquement, vérifié côté serveur (resolveTarget)
  const target = await resolveTarget(user, consultantParam ?? null);
  if (target.kind === "forbidden") redirect(`/activity/${formatMonth(month)}`);
  if (target.kind === "notfound") notFound();
  if (target.kind === "noprofile") {
    return (
      <>
        <header className="page-head">
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="eyebrow">Mon activité</span>
            <h1>{capital(monthLabel(month))}</h1>
          </div>
        </header>
        <section className="card">
          <p className="muted" style={{ margin: 0 }}>Ton compte n&apos;a pas de profil consultant : tu n&apos;as pas de compte rendu à saisir.</p>
          {["ADMIN", "MANAGER"].includes(user.role) && (
            <p style={{ margin: 0 }}><Link href={`/activity?month=${formatMonth(month)}`}>Voir l&apos;activité des consultants</Link></p>
          )}
        </section>
      </>
    );
  }
  const { consultant, isOwner, onBehalf } = target;

  const previousMonth = shiftMonth(month, -1);
  const [staffings, report, previous] = await Promise.all([
    loadMonthStaffings(consultant.id, month),
    loadReport(consultant.id, month),
    loadReport(consultant.id, previousMonth),
  ]);
  const status = report?.status ?? "DRAFT";
  const editable = canDo("edit", status, { role: user.role, isOwner });
  const allDays = daysOfMonth(month);

  const days: GridDay[] = allDays.map((d) => ({
    iso: isoDate(d),
    dayNum: d.getUTCDate(),
    letter: LETTERS[d.getUTCDay()],
    weekend: isWeekend(d),
    holiday: holidayName(d),
  }));
  const rows: GridRow[] = [
    ...staffings.map((s) => ({
      key: `BILLABLE:${s.id}`,
      kind: "BILLABLE" as const,
      staffingId: s.id,
      name: `${s.mission.account.name} · ${s.mission.title}`,
      sub: `Facturable · ${s.allocation} %`,
      allowed: allDays.filter((d) => staffingCovers(s, d)).map(isoDate),
    })),
    { key: "INTERNAL", kind: "INTERNAL", staffingId: null, name: "Interne", sub: "Formation, avant-vente", allowed: null },
    { key: "ABSENCE", kind: "ABSENCE", staffingId: null, name: "Absence", sub: "Congés, indisponibilité", allowed: null },
  ];
  const initial = (report?.entries ?? []).map((e) => {
    const x = toEntryInput(e);
    return { date: isoDate(x.date), kind: x.kind, staffingId: x.staffingId, days: x.days };
  });
  const incomplete = user.role === "ADMIN" ? await incompleteRates(staffings.map((s) => s.id)) : new Set<string>();
  const findings = report
    ? checkReport(
        { month, consultantId: consultant.id, entries: (report.entries ?? []).map(toEntryInput), comment: report.comment },
        staffings.map((s) => ({ ...s, missionStatus: s.mission.status, missionTitle: s.mission.title, ratesIncomplete: incomplete.has(s.id) })),
      ).filter((f) => !f.adminOnly || user.role === "ADMIN")
    : [];
  const version = `${report?.id ?? "new"}:${report?.updatedAt.getTime() ?? 0}:${status}:${initial.length}`;
  const qs = onBehalf ? `?consultant=${consultant.id}` : "";

  const banners: Banner[] = [];
  if (onBehalf) {
    banners.push({ tone: "warning", strong: `Saisie pour le compte de ${consultant.user.name}.`, text: "La soumission sera enregistrée à ton nom." });
  }
  if (report?.status === "SUBMITTED" && report.submittedAt) {
    const by = report.submittedBy && report.submittedById !== consultant.userId ? ` par ${report.submittedBy.name}` : "";
    banners.push({ tone: "violet", strong: `Soumis le ${dayLong(report.submittedAt)}${by}.`, text: "Ortal valide le rapport ; il n'est plus modifiable sauf s'il est renvoyé." });
  }
  if (report?.status === "VALIDATED" && report.validatedAt) {
    banners.push({ tone: "success", strong: `Validé le ${dayLong(report.validatedAt)} par ${report.validatedBy?.name ?? "Ortal"}.`, text: "Il est verrouillé ; seul un administrateur peut le rouvrir." });
  }
  if (report?.status === "REJECTED") {
    banners.push({ tone: "danger", strong: "Renvoyé par Ortal :", text: `${report.rejectionReason ?? "sans motif"}. Corrige puis soumets à nouveau.` });
  }
  if (staffings.length === 0) {
    banners.push({ tone: "warning", strong: "Aucun staffing ce mois-ci.", text: "Seules les lignes Interne et Absence sont disponibles." });
  }

  const prevBillable = (previous?.entries ?? []).filter((e) => e.kind === "BILLABLE").reduce((s, e) => s + num(e.days), 0);
  const prevTone: Record<ActivityStatus, string> = {
    DRAFT: "var(--neutral-ink)",
    SUBMITTED: "var(--violet-ink)",
    VALIDATED: "var(--success-ink)",
    REJECTED: "var(--danger-ink)",
  };

  return (
    <ActivityReportView
      month={formatMonth(month)}
      monthName={month.toLocaleDateString("fr-FR", { month: "long", timeZone: "UTC" })}
      title={capital(monthLabel(month))}
      eyebrow={onBehalf ? `Activité de ${consultant.user.name}` : "Mon activité"}
      status={report ? { label: STATUS_LABELS[status], chip: CHIP[status] } : { label: "Pas commencé", chip: "chip--outline" }}
      prevHref={`/activity/${formatMonth(previousMonth)}${qs}`}
      nextHref={`/activity/${formatMonth(shiftMonth(month, 1))}${qs}`}
      banners={banners}
      consultantId={onBehalf ? consultant.id : null}
      days={days}
      rows={rows}
      initial={initial}
      editable={editable}
      version={version}
      comment={report?.comment ?? ""}
      findings={findings}
      previous={{
        title: capital(monthLabel(previousMonth)),
        status: previous ? STATUS_LABELS[previous.status] : "Pas commencé",
        statusTone: previous ? prevTone[previous.status] : "var(--muted)",
        detail:
          previous?.status === "VALIDATED" && previous.validatedAt
            ? `le ${dayShort(previous.validatedAt)} · ${String(prevBillable).replace(".", ",")} j facturables`
            : previous
              ? `· ${String(prevBillable).replace(".", ",")} j facturables`
              : "",
      }}
    />
  );
}
