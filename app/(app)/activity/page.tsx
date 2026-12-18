import Link from "next/link";
import { redirect } from "next/navigation";
import type { ActivityStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import {
  daysOfMonth,
  formatMonth,
  holidayName,
  isWeekend,
  isWorkingDay,
  isoDate,
  monthLabel,
  monthOf,
  parseMonth,
  shiftMonth,
} from "@/lib/calendar";
import { STATUS_LABELS, num } from "@/lib/activity";
import { rejectReportAction, reopenReportAction, validateReportAction } from "./actions";
import { AdminBoard, type BoardRow } from "./AdminBoard";
import { checkReport } from "@/lib/activity-checks";
import { incompleteRates } from "@/lib/activity";
import { reminderPlan } from "@/lib/jobs/reminders";

export const dynamic = "force-dynamic";

const fmtDays = (n: number) => String(n).replace(".", ",");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dayShort = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" });
const dayTable = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const WEEKDAY = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const CHIP: Record<ActivityStatus, string> = { DRAFT: "", SUBMITTED: "chip--violet", VALIDATED: "chip--success", REJECTED: "chip--danger" };

// Filtre segmenté : Non soumis = pas commencé, brouillon ou renvoyé
const FILTERS = [
  { id: "all", label: "Tous" },
  { id: "todo", label: "Non soumis" },
  { id: "submitted", label: "Soumis" },
  { id: "validated", label: "Validés" },
] as const;
type FilterId = (typeof FILTERS)[number]["id"];
const inFilter = (f: FilterId, s: ActivityStatus | null) =>
  f === "all" ||
  (f === "todo" && (s === null || s === "DRAFT" || s === "REJECTED")) ||
  (f === "submitted" && s === "SUBMITTED") ||
  (f === "validated" && s === "VALIDATED");

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d={dir === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
    </svg>
  );
}

export default async function ActivityMonthViewPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; error?: string; status?: string; selected?: string }>;
}) {
  const user = await requireUser();
  const { month: raw, error, status: rawFilter, selected } = await searchParams;
  const month = parseMonth(raw) ?? monthOf(new Date());
  const m = formatMonth(month);
  // Vue mensuelle : ADMIN (tout) et MANAGER (lecture seule, ses missions). Les autres vont à leur rapport.
  if (user.role !== "ADMIN" && user.role !== "MANAGER") redirect(`/activity/${m}`);

  const ownProfile = await prisma.consultant.findUnique({ where: { userId: user.id }, select: { id: true } });
  const title = (eyebrow: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <div style={{ display: "flex", gap: 4 }}>
        <Link className="btn btn--secondary icon-btn" href={`/activity?month=${formatMonth(shiftMonth(month, -1))}`} aria-label="Mois précédent"><Chevron dir="left" /></Link>
        <Link className="btn btn--secondary icon-btn" href={`/activity?month=${formatMonth(shiftMonth(month, 1))}`} aria-label="Mois suivant"><Chevron dir="right" /></Link>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{capital(monthLabel(month))}</h1>
      </div>
    </div>
  );
  const errorBanner = error && <div className="banner banner--danger" role="alert"><span>{error}</span></div>;

  // ---------------------------------------------------------------- MANAGER (D2)
  if (user.role === "MANAGER") {
    const entries = await prisma.activityEntry.findMany({
      where: { report: { month }, staffing: { mission: { managerId: user.id } } },
      include: {
        report: { select: { status: true, consultant: { select: { id: true, user: { select: { name: true } } } } } },
        staffing: { select: { mission: { select: { id: true, title: true } } } },
      },
      orderBy: [{ date: "asc" }],
    });
    const byConsultant = new Map<string, { name: string; status: ActivityStatus; rows: typeof entries }>();
    for (const e of entries) {
      const c = e.report.consultant;
      const g = byConsultant.get(c.id) ?? { name: c.user.name, status: e.report.status, rows: [] };
      g.rows.push(e);
      byConsultant.set(c.id, g);
    }
    return (
      <>
        <header className="page-head">
          {title("Activité sur mes missions")}
          {ownProfile && <Link className="btn btn--secondary" href={`/activity/${m}`}>Mon compte rendu</Link>}
        </header>
        {errorBanner}
        <p className="page-sub">Lecture seule : jours déclarés sur les missions dont tu es manager. La validation est faite par un administrateur.</p>
        {byConsultant.size === 0 && (
          <section className="card"><p className="muted" style={{ margin: 0 }}>Aucun jour déclaré sur tes missions ce mois-ci.</p></section>
        )}
        {[...byConsultant.entries()].map(([id, g]) => (
          <section className="card card--flush" key={id}>
            <div className="card-head" style={{ alignItems: "center" }}>
              <h2>{g.name}</h2>
              <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span className="num muted" style={{ fontSize: 13 }}>{fmtDays(g.rows.reduce((s, e) => s + num(e.days), 0))} j</span>
                <span className={`chip ${CHIP[g.status]}`}>{STATUS_LABELS[g.status]}</span>
              </span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Date</th><th>Mission</th><th className="r">Jours</th></tr></thead>
                <tbody>
                  {g.rows.map((e) => (
                    <tr key={e.id}>
                      <td>{dayTable(e.date)}</td>
                      <td><Link href={`/missions/${e.staffing!.mission.id}`}>{e.staffing!.mission.title}</Link></td>
                      <td className="r">{fmtDays(num(e.days))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </>
    );
  }

  // ---------------------------------------------------------------- ADMIN
  const filter: FilterId = FILTERS.some((f) => f.id === rawFilter) ? (rawFilter as FilterId) : "all";
  const nextMonth = shiftMonth(month, 1);
  const consultants = await prisma.consultant.findMany({
    where: { OR: [{ active: true }, { activityReports: { some: { month } } }] },
    include: {
      user: { select: { name: true } },
      staffings: {
        where: { startDate: { lt: nextMonth }, OR: [{ endDate: null }, { endDate: { gte: month } }] },
        include: { mission: { select: { title: true, status: true, account: { select: { name: true } } } } },
        orderBy: { allocation: "desc" },
      },
      activityReports: {
        where: { month },
        include: { entries: { select: { date: true, kind: true, days: true, staffingId: true } }, submittedBy: { select: { name: true } }, validatedBy: { select: { name: true } } },
      },
    },
    orderBy: { user: { name: "asc" } },
  });

  const monthDays = daysOfMonth(month);
  const working = monthDays.filter(isWorkingDay);
  // C7 (incomplete rates) only for an ADMIN
  const incomplete = user.role === "ADMIN" ? await incompleteRates(consultants.flatMap((c) => c.staffings.map((s) => s.id))) : new Set<string>();
  const all = consultants.map((c) => {
    const r = c.activityReports[0] ?? null;
    const entries = r?.entries ?? [];
    const sum = (k: string) => entries.filter((e) => e.kind === k).reduce((s, e) => s + num(e.days), 0);
    const billable = sum("BILLABLE");
    const other = sum("INTERNAL") + sum("ABSENCE");
    const filled = new Set(entries.map((e) => isoDate(e.date)));
    const empty = working.filter((d) => !filled.has(isoDate(d))).length;
    // F2 checks C1–C6 on the saved report: first finding as chip, count in the tooltip
    const findings = r
      ? checkReport(
          { month, consultantId: c.id, entries: entries.map((e) => ({ ...e, days: num(e.days) })), comment: r.comment },
          c.staffings.map((s) => ({ ...s, missionStatus: s.mission.status, missionTitle: s.mission.title, ratesIncomplete: incomplete.has(s.id) })),
        ).filter((f) => !f.adminOnly || user.role === "ADMIN")
      : [];
    const first = findings.find((f) => f.severity === "block") ?? findings[0];
    const short: Record<string, (f: typeof findings[number]) => string> = {
      C1: () => "Plus d'1 jour sur une date",
      C2: () => "Hors période du staffing",
      C3: (f) => `${WEEKDAY[new Date(`${f.dates[0]}T00:00:00Z`).getUTCDay()]} ${Number(f.dates[0].slice(8))} facturé`,
      C4: () => "Au-delà de l'allocation",
      C5: (f) => `${f.dates.length} jour${f.dates.length > 1 ? "s" : ""} vide${f.dates.length > 1 ? "s" : ""}`,
      C6: () => "Mission non active",
      C7: () => "Taux incomplets",
    };
    const check: BoardRow["check"] = !r
      ? { text: "—", tone: "none", count: 0, detail: "" }
      : first
        ? { text: short[first.code](first), tone: first.severity === "block" ? "block" : "warning", count: findings.length, detail: findings.map((f) => `${f.code} · ${f.message}`).join("\n") }
        : { text: "Aucune alerte", tone: "ok", count: 0, detail: "" };
    const main = c.staffings[0];
    const sub = main
      ? `${main.mission.account.name} · ${main.mission.title}${main.allocation < 100 ? ` · ${main.allocation} %` : ""}${c.staffings.length > 1 ? ` (+${c.staffings.length - 1})` : ""}`
      : "Sans staffing ce mois-ci";
    return { c, r, billable, other, empty, check, sub, clean: findings.length === 0 };
  });

  const counts: Record<FilterId, number> = {
    all: all.length,
    todo: all.filter((x) => inFilter("todo", x.r?.status ?? null)).length,
    submitted: all.filter((x) => inFilter("submitted", x.r?.status ?? null)).length,
    validated: all.filter((x) => inFilter("validated", x.r?.status ?? null)).length,
  };
  const shown = all.filter((x) => inFilter(filter, x.r?.status ?? null));
  const totalBillable = all.reduce((s, x) => s + x.billable, 0);
  const sel =
    all.find((x) => x.c.id === selected) ?? shown.find((x) => x.r?.status === "SUBMITTED") ?? shown[0] ?? null;
  const qs = (extra: Record<string, string>) =>
    `/activity?${new URLSearchParams({ month: m, ...(filter !== "all" ? { status: filter } : {}), ...extra })}`;

  const rows: BoardRow[] = shown.map(({ c, r, billable, other, check, sub, clean }) => ({
    consultantId: c.id,
    reportId: r?.id ?? null,
    name: c.user.name,
    sub,
    status: r ? { label: STATUS_LABELS[r.status], chip: CHIP[r.status] } : { label: "Pas commencé", chip: "chip--outline" },
    // bulk validation only for submitted reports with no warning (F2)
    submitted: r?.status === "SUBMITTED" && clean,
    billable: r ? fmtDays(billable) : null,
    other: r ? fmtDays(other) : null,
    check,
    submittedAt: r?.submittedAt && r.status !== "DRAFT" ? dayShort(r.submittedAt) : null,
    href: qs({ selected: c.id }),
  }));

  const filters = (
    <nav className="segmented" aria-label="Filtrer par statut" style={{ alignSelf: "flex-start" }}>
      {FILTERS.map((f) => (
        <Link key={f.id} href={`/activity?${new URLSearchParams({ month: m, ...(f.id !== "all" ? { status: f.id } : {}) })}`} aria-current={f.id === filter ? "true" : undefined}>
          {f.label} <span className="num">{counts[f.id]}</span>
        </Link>
      ))}
    </nav>
  );

  // Carte de détail du consultant sélectionné
  let aside: React.ReactNode = null;
  if (sel) {
    const { c, r, empty } = sel;
    const byDay = new Map<string, string>();
    for (const e of r?.entries ?? []) {
      const k = isoDate(e.date);
      // un jour facturable l'emporte à l'affichage sur interne / absence
      if (byDay.get(k) !== "BILLABLE") byDay.set(k, e.kind);
    }
    const lead = (monthDays[0].getUTCDay() + 6) % 7; // semaine du lundi au dimanche
    const sum = (k: string) => (r?.entries ?? []).filter((e) => e.kind === k).reduce((s, e) => s + num(e.days), 0);
    const chip = !r
      ? { label: "Pas commencé", cls: "chip--outline" }
      : r.status === "SUBMITTED" && r.submittedAt
        ? { label: `Soumis le ${dayShort(r.submittedAt)}`, cls: "chip--violet" }
        : r.status === "VALIDATED" && r.validatedAt
          ? { label: `Validé le ${dayShort(r.validatedAt)}`, cls: "chip--success" }
          : { label: STATUS_LABELS[r.status], cls: CHIP[r.status] };
    const detailHref = `/activity/${m}?consultant=${c.id}`;
    aside = (
      <section className="card card--raised" style={{ padding: "18px 20px" }} aria-label={`Compte rendu de ${c.user.name}`}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <h2>{c.user.name}</h2>
          <span className={`chip ${chip.cls}`}>{chip.label}</span>
        </div>
        <div className="mini-cal" aria-label={`Aperçu du mois : ${fmtDays(sum("BILLABLE"))} jours facturables, ${fmtDays(sum("ABSENCE"))} d'absence`}>
          {["L", "M", "M", "J", "V", "S", "D"].map((l, i) => <span key={i} className="mini-cal-head">{l}</span>)}
          {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} className="mini-cal-day is-empty" />)}
          {monthDays.map((d) => {
            const kind = byDay.get(isoDate(d));
            const cls = holidayName(d) ? "is-holiday" : kind ? `is-${kind.toLowerCase()}` : isWeekend(d) ? "is-weekend" : "";
            return <span key={isoDate(d)} className={`mini-cal-day ${cls}`}>{d.getUTCDate()}</span>;
          })}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 12, color: "var(--muted)" }}>
          <span><span className="num" style={{ color: "var(--accent-ink)", fontWeight: 600 }}>{fmtDays(sum("BILLABLE"))}</span> facturables</span>
          <span><span className="num" style={{ color: "var(--info-ink)", fontWeight: 600 }}>{fmtDays(sum("INTERNAL"))}</span> interne</span>
          <span><span className="num" style={{ color: "var(--row-absence-ink)", fontWeight: 600 }}>{fmtDays(sum("ABSENCE"))}</span> absence</span>
          <span><span className="num" style={{ fontWeight: 600 }}>{r ? empty : working.length}</span> vide{(r ? empty : working.length) > 1 ? "s" : ""}</span>
        </div>
        {r?.comment && <p style={{ margin: 0, fontSize: 13 }}><span className="muted">Commentaire :</span> {r.comment}</p>}
        {r?.submittedBy && r.submittedById !== c.userId && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Saisi par {r.submittedBy.name}</p>}
        {r?.status === "REJECTED" && r.rejectionReason && <p style={{ margin: 0, fontSize: 13, color: "var(--danger-ink)" }}>Renvoyé : {r.rejectionReason}</p>}

        {r?.status === "SUBMITTED" && (
          <>
            <form id={`validate-${r.id}`} action={validateReportAction}>
              <input type="hidden" name="reportId" value={r.id} />
            </form>
            <form action={rejectReportAction} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <input type="hidden" name="reportId" value={r.id} />
              <div>
                <label htmlFor="motif" className="field-label" style={{ marginTop: 0 }}>Motif, si tu le renvoies</label>
                <textarea id="motif" name="reason" required className="textarea" style={{ minHeight: 64 }} placeholder="Ex. : le 22 décembre manque" />
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="submit" form={`validate-${r.id}`} formNoValidate className="btn btn--success" style={{ flex: 1, justifyContent: "center" }}>Valider</button>
                <button type="submit" className="btn btn--danger-ghost" style={{ flex: 1, justifyContent: "center" }}>Renvoyer</button>
              </div>
            </form>
          </>
        )}
        {r?.status === "VALIDATED" && (
          <form action={reopenReportAction} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <input type="hidden" name="reportId" value={r.id} />
            <div>
              <label htmlFor="motif-reopen" className="field-label" style={{ marginTop: 0 }}>Motif de la réouverture</label>
              <textarea id="motif-reopen" name="reason" required className="textarea" style={{ minHeight: 64 }} placeholder="Ex. : erreur sur le 15 décembre" />
            </div>
            <button type="submit" className="btn btn--danger-ghost" style={{ justifyContent: "center" }}>Rouvrir le compte rendu</button>
          </form>
        )}
        <Link className="btn btn--secondary" href={detailHref} style={{ justifyContent: "center" }}>
          {!r || r.status === "DRAFT" || r.status === "REJECTED" ? "Saisir pour son compte" : "Voir le compte rendu"}
        </Link>
      </section>
    );
  }

  const plan = await reminderPlan(month, new Date());
  const codeLabel = (code: string) => code.replace("m-", "M−").replace("m+", "M+");
  const remindersCard = (
    <section className="card card--dark" style={{ padding: "18px 20px", gap: 12 }} aria-label="Relances automatiques">
      <h2>Relances automatiques</h2>
      {plan.map((p) => (
        <div key={p.code} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          <span aria-hidden="true" style={{ width: 10, height: 10, marginTop: 5, borderRadius: "var(--r-pill)", flex: "0 0 10px", background: p.past ? "var(--plan-past-dot)" : "var(--cyan-glow)", boxShadow: p.past ? "var(--plan-past-halo)" : "var(--plan-next-halo)" }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>
              {p.date.toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })} · {codeLabel(p.code)}
            </span>
            <span style={{ fontSize: 13, color: "var(--on-dark-muted)" }}>
              {p.escalation
                ? p.past ? `Liste des manquants envoyée à l'admin (${p.sent} envoi${p.sent > 1 ? "s" : ""})` : "Liste des manquants envoyée à l'admin"
                : p.past
                  ? `${p.sent} relance${p.sent > 1 ? "s" : ""} envoyée${p.sent > 1 ? "s" : ""}`
                  : `${p.recipients} consultant${p.recipients > 1 ? "s" : ""} à ce jour${p.code === "m-5" ? " · mail avec leur pré-remplissage" : ""}`}
            </span>
          </div>
        </div>
      ))}
      <a href="/admin/jobs?job=reminders" style={{ color: "var(--cyan-glow)", fontSize: 13, fontWeight: 600 }}>Journal des exécutions</a>
    </section>
  );

  return (
    <>
      <AdminBoard
        month={m}
        rows={rows}
        selectedId={sel?.c.id ?? null}
        totalBillable={fmtDays(totalBillable)}
        totalCount={all.length}
        header={title("Activité des consultants")}
        extraAction={ownProfile ? <Link className="btn btn--secondary" href={`/activity/${m}`}>Mon compte rendu</Link> : null}
        filters={<>{errorBanner}{filters}</>}
        aside={<>{aside}{remindersCard}</>}
      />
    </>
  );
}
