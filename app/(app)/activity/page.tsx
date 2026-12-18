import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { formatMonth, monthLabel, monthOf, parseMonth, shiftMonth, workingDaysOfMonth } from "@/lib/calendar";
import { STATUS_LABELS, num } from "@/lib/activity";
import { bulkValidateAction, rejectReportAction, reopenReportAction, validateReportAction } from "./actions";

export const dynamic = "force-dynamic";

const fmtDays = (n: number) => String(n).replace(".", ",");
const fr = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

export default async function ActivityMonthViewPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; error?: string }>;
}) {
  const user = await requireUser();
  const { month: raw, error } = await searchParams;
  const month = parseMonth(raw) ?? monthOf(new Date());
  const m = formatMonth(month);
  // Vue mensuelle : ADMIN (tout) et MANAGER (lecture seule, ses missions). Les autres vont à leur rapport.
  if (user.role !== "ADMIN" && user.role !== "MANAGER") redirect(`/activity/${m}`);

  const header = (
    <>
      <div className="row space-between mb">
        <h1 style={{ margin: 0 }}>Activité · {monthLabel(month)}</h1>
        <div className="row">
          <Link className="btn secondary small" href={`/activity?month=${formatMonth(shiftMonth(month, -1))}`}>← Mois précédent</Link>
          <Link className="btn secondary small" href={`/activity?month=${formatMonth(shiftMonth(month, 1))}`}>Mois suivant →</Link>
          <Link className="btn small" href={`/activity/${m}`}>Mon compte rendu</Link>
        </div>
      </div>
      {error && <div className="error-box" role="alert">{error}</div>}
      <p className="muted small mb">{workingDaysOfMonth(month).length} jours ouvrés dans le mois.</p>
    </>
  );

  if (user.role === "MANAGER") {
    // D2 : lecture seule, uniquement les jours déclarés sur les missions qu'il gère
    const entries = await prisma.activityEntry.findMany({
      where: { report: { month }, staffing: { mission: { managerId: user.id } } },
      include: {
        report: { select: { status: true, consultant: { select: { id: true, user: { select: { name: true } } } } } },
        staffing: { select: { mission: { select: { id: true, title: true } } } },
      },
      orderBy: [{ date: "asc" }],
    });
    const byConsultant = new Map<string, { name: string; status: string; rows: typeof entries }>();
    for (const e of entries) {
      const c = e.report.consultant;
      const g = byConsultant.get(c.id) ?? { name: c.user.name, status: e.report.status, rows: [] };
      g.rows.push(e);
      byConsultant.set(c.id, g);
    }
    return (
      <>
        {header}
        <p className="muted small mb">Lecture seule : jours déclarés sur les missions dont vous êtes manager. La validation est faite par un administrateur.</p>
        {byConsultant.size === 0 && <div className="panel"><p className="muted">Aucun jour déclaré sur vos missions ce mois-ci.</p></div>}
        {[...byConsultant.entries()].map(([id, g]) => (
          <div className="panel" key={id}>
            <h2>
              {g.name} <span className={`badge AR_${g.status}`}>{STATUS_LABELS[g.status as keyof typeof STATUS_LABELS]}</span>{" "}
              <span className="muted small">{fmtDays(g.rows.reduce((s, e) => s + num(e.days), 0))} jour(s)</span>
            </h2>
            <table>
              <thead><tr><th>Date</th><th>Mission</th><th>Jours</th></tr></thead>
              <tbody>
                {g.rows.map((e) => (
                  <tr key={e.id}>
                    <td className="small">{fr(e.date)}</td>
                    <td><Link href={`/missions/${e.staffing!.mission.id}`}>{e.staffing!.mission.title}</Link></td>
                    <td>{fmtDays(num(e.days))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </>
    );
  }

  // ADMIN : tous les consultants actifs, plus ceux (inactifs) qui ont un rapport ce mois-ci
  const consultants = await prisma.consultant.findMany({
    where: { OR: [{ active: true }, { activityReports: { some: { month } } }] },
    include: {
      user: { select: { name: true } },
      activityReports: {
        where: { month },
        include: { entries: { select: { kind: true, days: true } }, submittedBy: { select: { name: true } } },
      },
    },
    orderBy: { user: { name: "asc" } },
  });
  const rows = consultants.map((c) => {
    const r = c.activityReports[0] ?? null;
    const sum = (k: string) => (r?.entries ?? []).filter((e) => e.kind === k).reduce((s, e) => s + num(e.days), 0);
    return { c, r, billable: sum("BILLABLE"), internal: sum("INTERNAL"), absence: sum("ABSENCE") };
  });
  const submitted = rows.filter((x) => x.r?.status === "SUBMITTED").map((x) => x.r!.id);
  const totalBillable = rows.reduce((s, x) => s + x.billable, 0);

  return (
    <>
      {header}
      <div className="panel">
        <div className="row space-between mb">
          <div className="row">
            {submitted.length > 0 && (
              <form action={bulkValidateAction}>
                <input type="hidden" name="month" value={m} />
                <input type="hidden" name="reportIds" value={submitted.join(",")} />
                <button type="submit">Valider les {submitted.length} compte(s) rendu(s) soumis</button>
              </form>
            )}
          </div>
          <a className="btn secondary" href={`/activity/export?month=${m}`}>Exporter le mois (XLSX)</a>
        </div>
        <table>
          <thead>
            <tr><th>Consultant</th><th>Statut</th><th>Facturable</th><th>Interne</th><th>Absence</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {rows.map(({ c, r, billable, internal, absence }) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/activity/${m}?consultant=${c.id}`}>{c.user.name}</Link>
                  {r?.submittedBy && r.submittedById !== c.userId && <div className="muted small">saisi par {r.submittedBy.name}</div>}
                  {r?.status === "REJECTED" && r.rejectionReason && <div className="muted small">Motif : {r.rejectionReason}</div>}
                </td>
                <td><span className={`badge AR_${r?.status ?? "NONE"}`}>{r ? STATUS_LABELS[r.status] : "Non commencé"}</span></td>
                <td>{fmtDays(billable)}</td>
                <td>{fmtDays(internal)}</td>
                <td>{fmtDays(absence)}</td>
                <td>
                  {r?.status === "SUBMITTED" && (
                    <div className="row">
                      <form action={validateReportAction}>
                        <input type="hidden" name="reportId" value={r.id} />
                        <button type="submit" className="small">Valider</button>
                      </form>
                      <form action={rejectReportAction} className="row">
                        <input type="hidden" name="reportId" value={r.id} />
                        <input name="reason" required placeholder="Motif du refus" aria-label={`Motif du refus pour ${c.user.name}`} style={{ width: 170 }} />
                        <button type="submit" className="danger small">Refuser</button>
                      </form>
                    </div>
                  )}
                  {r?.status === "VALIDATED" && (
                    <form action={reopenReportAction} className="row">
                      <input type="hidden" name="reportId" value={r.id} />
                      <input name="reason" required placeholder="Motif de la réouverture" aria-label={`Motif de la réouverture pour ${c.user.name}`} style={{ width: 190 }} />
                      <button type="submit" className="secondary small">Rouvrir</button>
                    </form>
                  )}
                  {(!r || r.status === "DRAFT" || r.status === "REJECTED") && (
                    <Link className="small" href={`/activity/${m}?consultant=${c.id}`}>Saisir pour son compte</Link>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">Aucun consultant actif.</td></tr>}
          </tbody>
          <tfoot>
            <tr>
              <th>Total</th><th></th>
              <th data-testid="total-billable">{fmtDays(totalBillable)}</th>
              <th>{fmtDays(rows.reduce((s, x) => s + x.internal, 0))}</th>
              <th>{fmtDays(rows.reduce((s, x) => s + x.absence, 0))}</th>
              <th></th>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
