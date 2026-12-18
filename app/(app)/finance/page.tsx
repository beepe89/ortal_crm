import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { fmtEur, loadActuals, loadIdle, loadMarginSeries, periodRange, totals, type Period } from "@/lib/margin";
import { parseMonth, formatMonth, monthOf } from "@/lib/calendar";

export const dynamic = "force-dynamic";

const pct = (x: number | null) => (x === null ? "—" : `${(Math.round(x * 1000) / 10).toLocaleString("fr-FR")} %`);
const k = (x: number) => (Math.round(x / 100) / 10).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const MONTH_SHORT = ["Janv.", "Févr.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."];

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ period?: string; month?: string; all?: string }> }) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const period: Period = sp.period === "quarter" || sp.period === "year" ? sp.period : "month";
  const anchor = parseMonth(sp.month) ?? monthOf(new Date());
  const range = periodRange(period, anchor);
  const [rows, prevRows, idle, series] = await Promise.all([
    loadActuals(range.from, range.to),
    loadActuals(range.previous.from, range.previous.to),
    loadIdle(range.from, range.to),
    loadMarginSeries(new Date()),
  ]);
  const t = totals(rows);
  const prev = totals(prevRows);
  const idleCost = idle.reduce((s, x) => s + (x.cost ?? 0), 0);
  const idleDays = idle.reduce((s, x) => s + x.days, 0);
  const deltaPts = t.marginPct !== null && prev.marginPct !== null ? (t.marginPct - prev.marginPct) * 100 : null;
  const prevLabel = periodRange(period, range.previous.from).label.toLowerCase();
  const staffingCount = rows.filter((r) => r.kind === "staffing").length;
  const LIMIT = 8;
  const shown = sp.all ? rows : rows.slice(0, LIMIT);
  const maxBar = Math.max(1, ...series.map((s) => Math.abs(s.margin)));
  const q = (extra: Record<string, string>) => `/finance?${new URLSearchParams({ period, month: formatMonth(anchor), ...extra })}`;

  return (
    <>
      <header className="page-head" style={{ alignItems: "flex-start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h1 style={{ display: "flex", alignItems: "center", gap: 10 }}>
            Marge
            <span className="chip chip--confidential">
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
              Visible par l&apos;admin uniquement
            </span>
          </h1>
          <p className="page-sub" style={{ margin: 0 }}>{range.label} · jours validés × TJM du staffing · jalons échus des forfaits</p>
        </div>
        <nav className="segmented" aria-label="Période">
          <Link href={q({ period: "month" })} aria-current={period === "month" ? "true" : undefined}>{periodRange("month", anchor).label.split(" ")[0]}</Link>
          <Link href={q({ period: "quarter" })} aria-current={period === "quarter" ? "true" : undefined}>Trimestre</Link>
          <Link href={q({ period: "year" })} aria-current={period === "year" ? "true" : undefined}>Année</Link>
        </nav>
      </header>

      <section className="kpi-grid" aria-label="Indicateurs">
        <div className="card kpi">
          <span className="kpi-label">Chiffre d&apos;affaires</span>
          <span className="kpi-value">{fmtEur(t.revenue)}</span>
          <span className="kpi-foot">{staffingCount} staffing{staffingCount > 1 ? "s" : ""} en régie{rows.length > staffingCount ? ` · ${rows.length - staffingCount} forfait${rows.length - staffingCount > 1 ? "s" : ""}` : ""}</span>
        </div>
        <div className="card kpi">
          <span className="kpi-label">Coût consultants</span>
          <span className="kpi-value">{fmtEur(t.cost)}</span>
          <span className="kpi-foot">freelances et salariés{t.incomplete ? ` · ${t.incomplete} taux à renseigner` : ""}</span>
        </div>
        <div className="card card--dark kpi">
          <span className="kpi-label">Marge brute</span>
          <span className="kpi-value">{fmtEur(t.margin)}</span>
          <span className="kpi-foot" style={{ color: "var(--cyan-glow)" }}>
            {pct(t.marginPct)}{deltaPts !== null ? ` · ${deltaPts >= 0 ? "+" : "−"}${Math.abs(Math.round(deltaPts * 10) / 10).toLocaleString("fr-FR")} pts vs ${prevLabel}` : ""}
          </span>
        </div>
        <div className="card kpi">
          <span className="kpi-label">Intercontrat salariés</span>
          <span className="kpi-value" style={{ color: idleCost ? "var(--warning-ink)" : undefined }}>{fmtEur(idleCost)}</span>
          <span className="kpi-foot">{idle.length ? idle.slice(0, 2).map((x) => `${x.name} · ${x.days.toLocaleString("fr-FR")} j sans mission${x.cost === null ? " (coût à renseigner)" : ""}`).join(" ; ") : "aucun jour sans mission"}{idle.length > 2 ? ` (+${idle.length - 2})` : ""}</span>
        </div>
      </section>

      <section className="card">
        <div className="card-head" style={{ alignItems: "center" }}>
          <h2>Marge brute par mois <span className="muted small">(k€)</span></h2>
          <span className="small muted">
            <span className="legend-swatch" style={{ background: "#4351F2" }} />Réalisé
            <span className="legend-swatch" style={{ marginLeft: 14, background: "repeating-linear-gradient(135deg, #C7CDFE 0 3px, #E8EBFF 3px 6px)" }} />Prévision
          </span>
        </div>
        <div className="margin-chart" role="img" aria-label={`Marge brute par mois : ${series.map((s) => `${MONTH_SHORT[s.month.getUTCMonth()]} ${k(s.margin)} k€${s.forecast ? " (prévision)" : ""}`).join(", ")}`}>
          {series.map((s) => (
            <div className="col" key={s.month.toISOString()}>
              <span className="val">{k(s.margin)}</span>
              <div className={`bar-v ${s.forecast ? "bar-v--forecast" : ""} ${s.margin < 0 ? "bar-v--negative" : ""}`} style={{ height: `${Math.max(2, (Math.abs(s.margin) / maxBar) * 140)}px` }} />
            </div>
          ))}
        </div>
        <div className="margin-chart-axis" aria-hidden="true">{series.map((s) => <span key={s.month.toISOString()}>{MONTH_SHORT[s.month.getUTCMonth()]}</span>)}</div>
      </section>

      <section className="card card--flush">
        <div className="card-head">
          <h2>Par staffing</h2>
          <a href={`/finance/export?${new URLSearchParams({ period, month: formatMonth(anchor) })}`} style={{ fontSize: 13, fontWeight: 600 }}>Exporter en XLSX</a>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Consultant</th><th>Client · mission</th><th className="r">Jours</th><th className="r">TJM vente</th><th className="r">TJM consultant</th><th className="r">Marge</th><th>Taux</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.key}>
                  <th scope="row" style={{ fontWeight: 600 }}>
                    {r.consultantName}
                    {r.contractType === "EMPLOYEE" && <span className="chip chip--accent" style={{ marginLeft: 6, fontSize: 11, padding: "1px 7px" }}>salarié</span>}
                    {r.kind === "milestones" && <span className="chip chip--violet" style={{ marginLeft: 6, fontSize: 11, padding: "1px 7px" }}>forfait</span>}
                  </th>
                  <td><Link href={`/missions/${r.missionId}`} style={{ color: "inherit" }}>{r.accountName} · {r.missionTitle}</Link></td>
                  <td className="num r">{r.days.toLocaleString("fr-FR")}</td>
                  <td className="num r">
                    {r.kind === "milestones" ? <span title="Jalons échus sur la période">{fmtEur(r.revenue ?? 0)} <span className="muted small">jalons</span></span> : r.sellRate !== null ? fmtEur(r.sellRate) : <span style={{ color: "var(--danger-ink)", fontWeight: 600 }}>À renseigner</span>}
                  </td>
                  <td className="num r">
                    {r.costRate !== null ? <span style={{ color: "var(--muted)" }}>{fmtEur(r.costRate)}{r.contractType === "EMPLOYEE" ? " coût" : ""}</span> : r.kind === "milestones" && r.cost !== null ? <span style={{ color: "var(--muted)" }}>{fmtEur(r.cost)} coût</span> : <span style={{ color: "var(--danger-ink)", fontWeight: 600 }}>À renseigner</span>}
                  </td>
                  <td className="num r" style={{ fontWeight: 600 }}>{r.margin !== null ? fmtEur(r.margin) : "—"}</td>
                  <td className="num">
                    {r.marginPct !== null ? (
                      <><span className={`rate-bar ${r.marginPct >= 0.33 ? "rate-bar--high" : ""}`}><span style={{ width: `${Math.max(0, Math.min(100, r.marginPct * 200))}%` }} /></span>{pct(r.marginPct)}</>
                    ) : r.kind === "milestones" && r.margin !== null ? <span className="muted small">aucun jalon échu</span> : <span style={{ color: "var(--danger-ink)", fontWeight: 600 }}>Incalculable</span>}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7} className="muted">Aucun jour validé sur la période.</td></tr>}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{shown.length} sur {rows.length} ligne{rows.length > 1 ? "s" : ""}</th>
                <td>{rows.length > LIMIT && !sp.all ? <Link href={q({ all: "1" })}>Afficher les {rows.length - LIMIT} autres</Link> : null}</td>
                <td className="num r" style={{ fontWeight: 600 }} data-total="days">{t.days.toLocaleString("fr-FR")}</td>
                <td />
                <td />
                <td className="num r" style={{ fontWeight: 600 }} data-total="margin">{fmtEur(t.margin)}</td>
                <td className="num">{pct(t.marginPct)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </>
  );
}
