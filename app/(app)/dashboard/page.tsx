import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { llmProvider } from "@/lib/llm";
import { formatMonth, monthLabel } from "@/lib/calendar";
import { STATUS_LABELS } from "@/lib/activity";
import { fmtEur } from "@/lib/margin";
import { bestSignals, consultantHome, forecastKpi, pipeline, reportsKpi, signalsKpi, toValidateCount, todos, upcomingAvailability, workingDaysLeft, type Todo } from "@/lib/dashboard";
import { SearchBox } from "@/components/SearchBox";
import { SubmitButton } from "@/components/SubmitButton";
import { remindNowAction } from "./actions";

export const dynamic = "force-dynamic";

const ICONS: Record<Todo["kind"], { d: string; bg: string; ink: string }> = {
  reports: { d: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4", bg: "var(--todo-reports-bg)", ink: "var(--todo-reports-ink)" },
  compliance: { d: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z", bg: "var(--todo-compliance-bg)", ink: "var(--todo-compliance-ink)" },
  ending: { d: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z", bg: "var(--todo-ending-bg)", ink: "var(--todo-ending-ink)" },
  rates: { d: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6", bg: "var(--todo-rates-bg)", ink: "var(--todo-rates-ink)" },
};
const STAGE_COLORS = ["var(--stage-1)", "var(--stage-2)", "var(--stage-3)", "var(--stage-4)"];
const ring = (score: number) => ({ "--deg": `${Math.round(score * 3.6)}deg`, "--ring": score >= 80 ? "var(--score-high)" : score >= 65 ? "var(--score-mid)" : "var(--score-low)" }) as React.CSSProperties;
const kEur = (x: number) => `${Math.round(x / 1000).toLocaleString("fr-FR")} k€`;
const pct = (x: number | null) => (x === null ? "—" : `${(Math.round(x * 1000) / 10).toLocaleString("fr-FR")} %`);
const dayShort = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" });
const codeLabel = (code: string) => code.replace("m-", "M−").replace("m+", "M+");

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ notice?: string; reminded?: string; skipped?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  if (user.role === "CONSULTANT") return <ConsultantDashboard userId={user.id} name={user.name} now={now} notice={sp.notice} />;

  const isAdmin = user.role === "ADMIN";
  const seesSignals = user.role === "ADMIN" || user.role === "COMMERCIAL";
  const [reports, toValidate, forecast, signals, items, pipe, best, avail] = await Promise.all([
    reportsKpi(now), toValidateCount(), user.role === "MANAGER" ? null : forecastKpi(now), seesSignals ? signalsKpi(now) : null,
    todos(now, user.role), pipeline(), seesSignals ? bestSignals(now) : [], upcomingAvailability(now),
  ]);
  const dateLine = now.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const left = workingDaysLeft(now);
  const monthName = monthLabel(reports.month).split(" ")[0];
  const maxStage = Math.max(1, ...pipe.stages.map((s) => s.amount));
  const MONTHS = ["Janv.", "Févr.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."];

  return (
    <>
      <header className="page-head" style={{ alignItems: "center" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1 style={{ display: "flex", alignItems: "center", gap: 10 }}>
            Tableau de bord
            {llmProvider() === "fake" && <span className="chip chip--warning" title="Sans clé d'API, l'IA et la veille fonctionnent sur des données de démonstration">IA en mode démo</span>}
          </h1>
          <p className="page-sub" style={{ margin: 0 }}>
            {dateLine.charAt(0).toUpperCase() + dateLine.slice(1)} · {left} jour{left > 1 ? "s" : ""} ouvré{left > 1 ? "s" : ""} avant la clôture de {monthName}
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <SearchBox />
          <Link className="btn" href="/opportunities/new">+ Nouvelle opportunité</Link>
        </div>
      </header>
      {sp.notice === "password" && <div className="banner banner--success"><span>Mot de passe mis à jour.</span></div>}
      {sp.reminded !== undefined && (
        <div className="banner banner--success" role="status">
          <span>{Number(sp.reminded)} relance{Number(sp.reminded) > 1 ? "s" : ""} envoyée{Number(sp.reminded) > 1 ? "s" : ""}{Number(sp.skipped) ? ` · ${sp.skipped} consultant${Number(sp.skipped) > 1 ? "s" : ""} déjà relancé${Number(sp.skipped) > 1 ? "s" : ""} aujourd'hui` : ""}.</span>
        </div>
      )}

      <section className="kpi-grid" aria-label="Indicateurs">
        <div className="card kpi" data-kpi="reports">
          <span className="kpi-label">CRA de {monthName} soumis</span>
          <span className="kpi-value"><span data-value>{reports.submitted}</span> <span className="muted" style={{ fontSize: 20 }}>/ {reports.owed}</span></span>
          <div className="bar" aria-hidden="true"><span style={{ width: `${reports.owed ? Math.round((reports.submitted / reports.owed) * 100) : 0}%` }} /></div>
          <span className="kpi-foot">{reports.nextReminder ? `Relance automatique le ${dayShort(reports.nextReminder.date)} (${codeLabel(reports.nextReminder.kind.code)})` : "Plus de relance ce mois-ci"}</span>
        </div>
        {user.role === "COMMERCIAL" ? (
          <Link className="card kpi" href="/opportunities" style={{ color: "inherit" }} data-kpi="pipeline">
            <span className="kpi-label">Opportunités ouvertes</span>
            <span className="kpi-value" data-value>{pipe.count}</span>
            <span className="kpi-foot" style={{ color: "var(--accent-ink)", fontWeight: 600 }}>Voir le pipeline →</span>
          </Link>
        ) : (
          <div className="card kpi" data-kpi="validate">
            <span className="kpi-label">Rapports à valider</span>
            <span className="kpi-value" data-value>{toValidate}</span>
            <Link className="kpi-foot" href={`/activity?month=${formatMonth(reports.month)}`} style={{ fontWeight: 600 }}>Ouvrir la vue mensuelle →</Link>
          </div>
        )}
        {forecast && (
          <div className="card kpi" data-kpi="margin">
            <span className="kpi-label">Marge prévue · {monthName}</span>
            {isAdmin ? (
              <>
                <span className="kpi-value" data-value>{fmtEur(forecast.margin)}</span>
                <span className="kpi-foot" style={{ color: "var(--success-ink)", fontWeight: 600 }}>{pct(forecast.pct)} du chiffre d&apos;affaires · prévision</span>
              </>
            ) : (
              <>
                <span className="kpi-value" data-value>{pct(forecast.pct)}</span>
                <span className="kpi-foot">taux de marge prévu · prévision</span>
              </>
            )}
          </div>
        )}
        {signals && (
          <Link className="card card--dark kpi" href="/signals" style={{ color: "var(--on-dark)" }} data-kpi="signals">
            <span className="kpi-label" style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--cyan-glow)" strokeWidth="1.8"><path d={ICONS.ending.d} /></svg>
              Nouveaux signaux IA
            </span>
            <span className="kpi-value" data-value>{signals.open}</span>
            <span className="kpi-foot" style={{ color: "var(--on-dark-muted)" }}>dont {signals.strong} avec un score au-dessus de 80</span>
          </Link>
        )}
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 20, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="card" aria-label="À traiter" data-section="todos">
            <h2>À traiter</h2>
            {items.map((t) => (
              <div className="todo-row" key={t.key} data-todo={t.kind}>
                <span className="todo-icon" style={{ background: ICONS[t.kind].bg }} aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ICONS[t.kind].ink} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[t.kind].d} /></svg>
                </span>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{t.title}</span>
                  <span className="muted small">{t.sub}</span>
                </div>
                {t.action === "remind" ? (
                  <form action={remindNowAction}><SubmitButton className="btn btn--soft btn--sm" pendingLabel="Envoi…">{t.cta}</SubmitButton></form>
                ) : (
                  <Link className="btn btn--soft btn--sm" href={t.href!}>{t.cta}</Link>
                )}
              </div>
            ))}
            {items.length === 0 && <p className="muted" style={{ margin: "8px 0 0" }}>Tout est à jour.</p>}
          </section>

          <section className="card" aria-label="Pipeline">
            <div className="card-head" style={{ alignItems: "baseline" }}>
              <h2>Pipeline</h2>
              <span className="muted small">{pipe.count} opportunité{pipe.count > 1 ? "s" : ""} · {kEur(pipe.amount)} · pondéré {kEur(pipe.weighted)}</span>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {pipe.stages.map((s, i) => (
                <Link key={s.stage} className="stage-card" href={`/opportunities?stage=${s.stage}`} style={{ color: "inherit" }} data-stage={s.stage}>
                  <span className="small" style={{ color: "var(--ink-2)" }}>{s.label}</span>
                  <span className="num" style={{ fontSize: 22, fontWeight: 600 }}>{s.count}</span>
                  <div className="bar" aria-hidden="true"><span style={{ width: `${Math.round((s.amount / maxStage) * 100)}%`, background: STAGE_COLORS[i] }} /></div>
                  <span className="muted small num">{kEur(s.amount)} · pondéré {kEur(s.weighted)}</span>
                </Link>
              ))}
            </div>
          </section>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {seesSignals && (
            <section className="card" aria-label="Meilleurs signaux IA">
              <div className="card-head"><h2>Meilleurs signaux IA</h2><Link href="/signals" style={{ fontSize: 13, fontWeight: 600 }}>Tout voir</Link></div>
              {best.map((s) => (
                <Link key={s.id} className="signal-card" href={`/signals?id=${s.id}`} style={{ marginBottom: 8, background: "var(--surface)" }}>
                  <div className="score-ring" style={ring(s.score)}><span>{s.score}</span></div>
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{s.companyName}</span>
                    <span className="muted small">{s.offers} offre{s.offers > 1 ? "s" : ""} · {s.line}</span>
                  </div>
                  <span className={`chip ${s.kind === "END_CLIENT" ? "chip--success" : "chip--intermediary"}`} style={{ fontSize: 11 }}>{s.kind === "END_CLIENT" ? "Client final" : "Intermédiaire"}</span>
                </Link>
              ))}
              {best.length === 0 && <p className="muted small" style={{ margin: 0 }}>Aucun signal à traiter.</p>}
            </section>
          )}
          <section className="card card--flush" aria-label="Disponibilités à venir">
            <div className="card-head"><h2>Disponibilités à venir</h2></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Consultant</th>{avail.months.map((m) => <th key={m.toISOString()} style={{ textAlign: "center" }}>{MONTHS[m.getUTCMonth()]}</th>)}</tr></thead>
                <tbody>
                  {avail.rows.map((r) => (
                    <tr key={r.id}>
                      <th scope="row" style={{ fontWeight: 600 }}><Link href={`/profiles/${r.id}`} style={{ color: "inherit" }}>{r.name}</Link></th>
                      {r.free.map((f, i) => (
                        <td key={i} style={{ textAlign: "center" }}><span className={`avail-cell ${f === 0 ? "avail-cell--busy" : f >= 100 ? "avail-cell--idle" : "avail-cell--partial"}`}>{f} %</span></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small" style={{ margin: 0, padding: "10px 20px 16px" }}>Capacité libre d&apos;après les staffings en cours · 100 % = intercontrat.</p>
          </section>
        </div>
      </div>
    </>
  );
}

async function ConsultantDashboard({ userId, name, now, notice }: { userId: string; name: string; now: Date; notice?: string }) {
  const home = await consultantHome(userId, now);
  const first = name.split(" ")[0];
  if (!home) {
    return (
      <>
        <header className="page-head"><h1>Bonjour {first}</h1></header>
        <section className="card"><p className="muted" style={{ margin: 0 }}>Ton profil consultant n&apos;est pas encore créé : contacte Ortal.</p></section>
      </>
    );
  }
  const monthName = monthLabel(home.month);
  const status = home.report?.status ?? null;
  const chip = status === "VALIDATED" ? "chip--success" : status === "SUBMITTED" ? "chip--violet" : status === "REJECTED" ? "chip--danger" : status === "DRAFT" ? "" : "chip--outline";
  const freelance = home.consultant.contractType === "FREELANCE";
  return (
    <>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="eyebrow">Bonjour {first}</span>
          <h1>Tableau de bord</h1>
        </div>
        <Link className="btn" href={`/activity/${home.monthKey}`}>Saisir mon activité</Link>
      </header>
      {notice === "password" && <div className="banner banner--success"><span>Mot de passe mis à jour.</span></div>}
      <section className="kpi-grid" aria-label="Mon mois">
        <Link className="card kpi" href={`/activity/${home.monthKey}`} style={{ color: "inherit" }} data-kpi="my-report">
          <span className="kpi-label">Mon compte rendu de {monthName}</span>
          <span><span className={`chip ${chip}`} style={{ fontSize: 14 }}>{status ? STATUS_LABELS[status] : "Pas commencé"}</span></span>
          <span className="kpi-foot">{status === "REJECTED" ? "Renvoyé : corrige-le puis soumets-le." : status === "SUBMITTED" || status === "VALIDATED" ? "Merci, rien à faire." : "À compléter et soumettre avant la fin du mois."}</span>
        </Link>
        <div className="card kpi" data-kpi="days">
          <span className="kpi-label">Jours déclarés</span>
          <span className="kpi-value"><span data-value>{home.declared.toLocaleString("fr-FR")}</span> <span className="muted" style={{ fontSize: 20 }}>/ {home.working} ouvrés</span></span>
          <div className="bar" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.round((home.declared / Math.max(1, home.working)) * 100))}%` }} /></div>
        </div>
        <div className="card kpi" data-kpi="next-reminder">
          <span className="kpi-label">Prochaine relance</span>
          <span className="kpi-value" style={{ fontSize: 22 }}>{status === "SUBMITTED" || status === "VALIDATED" ? "Aucune" : home.nextReminder ? dayShort(home.nextReminder.date) : "—"}</span>
          <span className="kpi-foot">{status === "SUBMITTED" || status === "VALIDATED" ? "Ton rapport est soumis." : "Par e-mail, tant que le rapport n'est pas soumis."}</span>
        </div>
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: 20, alignItems: "start" }}>
        <section className="card" aria-label="Ma mission">
          <h2>Ma mission</h2>
          {home.staffings.map((s) => (
            <div key={s.id} className="todo-row">
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{s.mission.account.name} · {s.mission.title}</div>
                <div className="muted small">{s.role} · {s.allocation} % · {s.endDate ? `jusqu'au ${s.endDate.toLocaleDateString("fr-FR", { timeZone: "UTC" })}` : "sans date de fin"}</div>
              </div>
            </div>
          ))}
          {home.staffings.length === 0 && <p className="muted" style={{ margin: 0 }}>Pas de mission en cours.</p>}
        </section>
        {freelance && (
          <section className="card" aria-label="Mes documents">
            <div className="card-head"><h2>Mes documents</h2><Link href={`/profiles/${home.consultant.id}#conformite`} style={{ fontSize: 13, fontWeight: 600 }}>Déposer un document</Link></div>
            {home.docs.map((d, i) => (
              <div key={i} className="todo-row">
                <span style={{ flex: 1 }}>{d.label}</span>
                <span className={`chip ${d.state === "valid" ? "chip--success" : d.state === "expiring" ? "chip--warning" : "chip--danger"}`}>
                  {d.state === "valid" ? "Valide" : d.state === "expiring" ? "À renouveler" : "Expiré"}{d.expiresAt ? ` · ${dayShort(d.expiresAt)}` : ""}
                </span>
              </div>
            ))}
            {home.docs.length === 0 && <p className="muted" style={{ margin: 0 }}>Aucun document déposé.</p>}
          </section>
        )}
      </div>
    </>
  );
}
