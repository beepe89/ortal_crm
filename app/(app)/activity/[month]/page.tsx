import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import {
  daysOfMonth,
  formatMonth,
  holidayName,
  isoDate,
  isWeekend,
  monthLabel,
  parseMonth,
  shiftMonth,
  workingDaysOfMonth,
} from "@/lib/calendar";
import { STATUS_LABELS, canDo, loadMonthStaffings, loadReport, staffingCovers, toEntryInput } from "@/lib/activity";
import { resolveTarget } from "../access";
import { ActivityForm, type GridDay, type GridRow } from "./ActivityGrid";

export const dynamic = "force-dynamic";

const DOW = ["di", "lu", "ma", "me", "je", "ve", "sa"];
const fmt = (d: Date | null) =>
  d ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : "";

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
        <h1>Compte rendu d&apos;activité</h1>
        <div className="panel">
          <p className="muted">Votre compte n&apos;a pas de profil consultant : vous n&apos;avez pas de compte rendu à saisir.</p>
          {["ADMIN", "MANAGER"].includes(user.role) && <p><Link href={`/activity?month=${formatMonth(month)}`}>Voir les comptes rendus du mois</Link></p>}
        </div>
      </>
    );
  }
  const { consultant, isOwner, onBehalf } = target;

  const [staffings, report] = await Promise.all([loadMonthStaffings(consultant.id, month), loadReport(consultant.id, month)]);
  const status = report?.status ?? "DRAFT";
  const editable = canDo("edit", status, { role: user.role, isOwner });
  const allDays = daysOfMonth(month);

  const days: GridDay[] = allDays.map((d) => ({
    iso: isoDate(d),
    dayNum: d.getUTCDate(),
    dow: DOW[d.getUTCDay()],
    off: isWeekend(d) || holidayName(d) !== null,
    holiday: holidayName(d),
  }));
  const rows: GridRow[] = [
    ...staffings.map((s) => ({
      key: `BILLABLE:${s.id}`,
      kind: "BILLABLE" as const,
      staffingId: s.id,
      label: s.mission.title,
      sub: `${s.mission.account.name} · ${s.allocation} %`,
      allowed: allDays.filter((d) => staffingCovers(s, d)).map(isoDate),
    })),
    { key: "INTERNAL", kind: "INTERNAL", staffingId: null, label: "Interne", sub: "formation, avant-vente…", allowed: null },
    { key: "ABSENCE", kind: "ABSENCE", staffingId: null, label: "Absence", allowed: null },
  ];
  const initial = (report?.entries ?? []).map((e) => {
    const x = toEntryInput(e);
    return { date: isoDate(x.date), kind: x.kind, staffingId: x.staffingId, days: x.days };
  });
  const version = `${report?.id ?? "new"}:${report?.updatedAt.getTime() ?? 0}:${status}:${initial.length}`;
  const qs = onBehalf ? `?consultant=${consultant.id}` : "";

  return (
    <>
      <div className="row space-between mb">
        <h1 style={{ margin: 0 }}>
          Compte rendu d&apos;activité · {monthLabel(month)}
          {onBehalf && <span className="muted" style={{ fontWeight: 400 }}> · {consultant.user.name}</span>}
        </h1>
        <div className="row">
          <Link className="btn secondary small" href={`/activity/${formatMonth(shiftMonth(month, -1))}${qs}`}>← Mois précédent</Link>
          <Link className="btn secondary small" href={`/activity/${formatMonth(shiftMonth(month, 1))}${qs}`}>Mois suivant →</Link>
        </div>
      </div>
      {onBehalf && (
        <div className="notice-box">Saisie pour le compte de {consultant.user.name} : la soumission sera enregistrée à votre nom.</div>
      )}

      <div className="panel">
        <p className="row" style={{ margin: "0 0 10px" }}>
          <span className={`badge AR_${status}`}>{report ? STATUS_LABELS[status] : "Non commencé"}</span>
          {report?.submittedAt && (
            <span className="muted small">
              Soumis le {fmt(report.submittedAt)}
              {report.submittedBy && report.submittedById !== consultant.userId && ` par ${report.submittedBy.name}`}
            </span>
          )}
          {report?.validatedAt && status === "VALIDATED" && (
            <span className="muted small">Validé le {fmt(report.validatedAt)} par {report.validatedBy?.name}</span>
          )}
        </p>
        {status === "REJECTED" && report?.rejectionReason && (
          <div className="error-box">Refusé : {report.rejectionReason}. Corrigez puis soumettez à nouveau.</div>
        )}
        {status === "SUBMITTED" && <p className="muted small">En attente de validation : le compte rendu n&apos;est plus modifiable.</p>}
        {status === "VALIDATED" && <p className="muted small">Validé et verrouillé. Seul un administrateur peut le rouvrir.</p>}
        {staffings.length === 0 && (
          <p className="muted small">Aucun staffing ce mois-ci : seules les lignes Interne et Absence sont disponibles.</p>
        )}

        <ActivityForm
          month={formatMonth(month)}
          consultantId={onBehalf ? consultant.id : null}
          days={days}
          rows={rows}
          initial={initial}
          editable={editable}
          version={version}
          comment={report?.comment ?? ""}
          workingDays={workingDaysOfMonth(month).length}
        />
        {!editable && report?.comment && <p className="small mt">Commentaire : {report.comment}</p>}
      </div>

      {user.role === "ADMIN" && (
        <p className="small"><Link href={`/activity?month=${formatMonth(month)}`}>← Tous les comptes rendus de {monthLabel(month)}</Link></p>
      )}
    </>
  );
}
