import Link from "next/link";
import type { SignalKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { SubmitButton } from "@/components/SubmitButton";
import { SOURCE_LABELS } from "@/lib/market/sources";
import { DISMISS_REASONS, STATUS_LABELS, loadEndClientMissions, loadSignalDetail, loadSignalList, monthLabel, precision, type MissionView } from "@/lib/market/view";
import { endClientPrecision } from "@/lib/market/end-client";
import { confirmEndClientAction, convertEndClientAction, convertSignalAction, dismissSignalAction, rejectEndClientAction, reopenSignalAction, snoozeSignalAction, watchSignalAction } from "./actions";

export const dynamic = "force-dynamic";

const SPARKLE = "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8z";
const ringColor = (score: number) => (score >= 80 ? "var(--score-high)" : score >= 65 ? "var(--score-mid)" : "var(--score-low)");
const ring = (score: number) => ({ "--deg": `${Math.round(score * 3.6)}deg`, "--ring": ringColor(score) }) as React.CSSProperties;
const initials = (n: string) => n.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
const ago = (d: Date, now: Date) => {
  const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (days <= 0) return `il y a ${Math.max(1, Math.floor((now.getTime() - d.getTime()) / 3_600_000))} h`;
  return days === 1 ? "hier" : `il y a ${days} j`;
};
const shortDate = (d: Date | null) => (d ? d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" }) : "");
const dateTime = (d: Date) => d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" }) + " à " + d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "numeric", minute: "2-digit" }).replace(":", " h ");
const kindChip = (kind: SignalKind, posterTypes: (string | null)[]) =>
  kind === "END_CLIENT"
    ? { cls: "chip--success", label: "Client final" }
    : posterTypes.includes("IT_SERVICES")
      ? { cls: "chip--intermediary", label: "Intermédiaire" }
      : posterTypes.includes("PLATFORM")
        ? { cls: "chip--intermediary", label: "Plateforme freelance" }
        : posterTypes.includes("UMBRELLA")
          ? { cls: "chip--intermediary", label: "Société de portage" }
          : { cls: "", label: "Cabinet de recrutement" };
const CONFIDENCE: Record<string, string> = { high: "confiance élevée", medium: "confiance moyenne", low: "confiance faible" };

export default async function SignalsPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; kind?: string; view?: string; error?: string; done?: string; client?: string }>;
}) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const sp = await searchParams;
  const now = new Date();
  const kind = sp.kind === "END_CLIENT" || sp.kind === "INTERMEDIARY" ? (sp.kind as SignalKind) : undefined;
  const view = sp.view === "done" ? "done" : "inbox";
  const endClient = sp.client === "1";
  const list = await loadSignalList({ kind, view, endClient }, now);
  const selectedId = sp.id ?? list[0]?.id;
  const detail = selectedId ? await loadSignalDetail(selectedId, now) : null;
  const missions = detail && detail.signal.kind === "INTERMEDIARY" ? await loadEndClientMissions(detail.offers.map((o) => o.id)) : [];
  const ecPrec = await endClientPrecision(now);
  const lastRun = await prisma.jobRun.findFirst({ where: { job: "market_watch", status: "OK" }, orderBy: { startedAt: "desc" } });
  const runDay = lastRun ? new Date(lastRun.startedAt.getTime() - 12 * 3_600_000) : null;
  const [read, sap] = runDay
    ? await Promise.all([
        prisma.jobPosting.count({ where: { lastSeenAt: { gte: runDay } } }),
        prisma.jobPosting.count({ where: { lastSeenAt: { gte: runDay }, status: { notIn: ["FILTERED"] } } }),
      ])
    : [0, 0];
  const runStats = (lastRun?.stats ?? {}) as Record<string, number>;
  const prec = await precision(now);
  const qs = (extra: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ kind, view: view === "done" ? "done" : undefined, client: endClient ? "1" : undefined, ...extra })) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/signals?${s}` : "/signals";
  };

  return (
    <>
      <header className="page-head" style={{ alignItems: "flex-end" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h1 style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" style={{ color: "var(--accent)" }} strokeWidth="1.8" strokeLinejoin="round"><path d={SPARKLE} /></svg>
            Signaux IA
          </h1>
          <p className="page-sub" style={{ margin: 0 }}>
            {lastRun ? (
              <>
                Veille du {dateTime(lastRun.startedAt)} · <span className="num">{read}</span> offres lues · <span className="num">{sap}</span> parlent de SAP ·{" "}
                <span className="num">{runStats.signalsCreated ?? 0}</span> nouveau{(runStats.signalsCreated ?? 0) > 1 ? "x" : ""} signa{(runStats.signalsCreated ?? 0) > 1 ? "ux" : "l"}
              </>
            ) : (
              "Aucune veille exécutée pour l'instant."
            )}
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {user.role === "ADMIN" && <Link href="/signals/queries" style={{ fontSize: 13, fontWeight: 600 }}>Requêtes de veille</Link>}
          {user.role === "ADMIN" && <Link className="btn btn--secondary btn--sm" href="/admin/jobs?job=market_watch#market_watch">Journal des exécutions</Link>}
        </div>
      </header>

      {sp.error && <div className="banner banner--danger" role="alert"><span>{sp.error}</span></div>}
      {sp.done === "dismissed" && <div className="banner banner--success" role="status"><span>Signal ignoré. Le motif sert à mesurer la précision de la veille.</span></div>}
      {sp.done === "snoozed" && <div className="banner banner--success" role="status"><span>Signal reporté : il reviendra dans 30 jours.</span></div>}
      {sp.done === "end_client_confirmed" && <div className="banner banner--success" role="status"><span>Client final confirmé : il est reporté sur toutes les offres de la même mission.</span></div>}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
        <section className="signal-list" aria-label="Liste des signaux">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <nav className="segmented" aria-label="Filtrer">
              <Link href={qs({ kind: undefined })} aria-current={!kind ? "true" : undefined}>Tous</Link>
              <Link href={qs({ kind: "END_CLIENT" })} aria-current={kind === "END_CLIENT" ? "true" : undefined}>Clients finaux</Link>
              <Link href={qs({ kind: "INTERMEDIARY" })} aria-current={kind === "INTERMEDIARY" ? "true" : undefined}>Intermédiaires</Link>
            </nav>
            <Link href={qs({ client: endClient ? undefined : "1", id: undefined })} aria-pressed={endClient} className={`chip ${endClient ? "chip--accent" : "chip--outline"}`} style={{ fontSize: 12 }}>
              Client final identifié
            </Link>
            <Link href={view === "done" ? qs({ view: undefined }) : qs({ view: "done" })} style={{ fontSize: 13 }}>
              {view === "done" ? "Signaux à traiter" : "Déjà traités"}
            </Link>
          </div>
          {list.map((s) => {
            const k = kindChip(s.kind, s.postings.map((p) => p.posterType));
            return (
              <Link key={s.id} className="signal-card" href={qs({ id: s.id })} aria-current={s.id === selectedId ? "true" : undefined}>
                <div className="score-ring" style={ring(s.score)}><span>{s.score}</span></div>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{s.companyName}</span>
                    <span style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "nowrap" }}>{ago(s.lastSeenAt, now)}</span>
                  </div>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>{s.line}</span>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <span className={`chip ${k.cls}`} style={{ fontSize: 11, padding: "2px 8px" }}>{k.label}</span>
                    <span className="chip" style={{ fontSize: 11, fontWeight: 500, padding: "2px 8px" }}>{s.offers} offre{s.offers > 1 ? "s" : ""}</span>
                    {s.status !== "OPEN" && <span className="chip chip--outline" style={{ fontSize: 11, padding: "2px 8px" }}>{STATUS_LABELS[s.status]}</span>}
                    {s.endClient && (
                      <span className="chip chip--success" style={{ fontSize: 11, padding: "2px 8px" }} title={s.endClient.confirmed ? "Client final confirmé" : "Client final probable"}>
                        {s.endClient.confirmed ? `Client : ${s.endClient.name}` : `Client probable : ${s.endClient.name} · ${s.endClient.score}`}
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
          {list.length === 0 && <p className="muted" style={{ padding: 14 }}>{endClient ? "Aucun signal d'intermédiaire avec un client final identifié." : view === "done" ? "Aucun signal traité." : "Aucun signal à traiter."}</p>}
          {prec.length > 0 && (
            <p className="muted small" style={{ margin: "6px 2px" }}>
              Précision ce mois :{" "}
              {prec.map((p) => `${p.converted} converti${p.converted > 1 ? "s" : ""}, ${p.wrong} écarté${p.wrong > 1 ? "s" : ""} (pas SAP, mauvaise entreprise)${p.rate !== null ? ` · ${p.rate} %` : ""} · ${p.version}`).join(" ; ")}
            </p>
          )}
          {ecPrec.length > 0 && (
            <p className="muted small" style={{ margin: "0 2px 6px" }} aria-label="Précision client final">
              Client final ce mois : {ecPrec.map((p) => `${p.label} ${p.confirmed} confirmé${p.confirmed > 1 ? "s" : ""} / ${p.rejected} rejeté${p.rejected > 1 ? "s" : ""}`).join(" · ")}
            </p>
          )}
        </section>

        {detail ? <Detail d={detail} now={now} missions={missions} /> : <article className="signal-detail"><p className="muted">Sélectionne un signal.</p></article>}
      </div>
    </>
  );
}

function Detail({ d, now, missions }: { d: NonNullable<Awaited<ReturnType<typeof loadSignalDetail>>>; now: Date; missions: MissionView[] }) {
  const s = d.signal;
  const k = kindChip(s.kind, s.postings.map((p) => p.posterType));
  const open = s.status === "OPEN" || s.status === "WATCHED" || (s.status === "SNOOZED" && (!s.snoozedUntil || s.snoozedUntil <= now));
  const willCreate = !s.accountId;
  return (
    <article className="signal-detail" aria-label={`Signal ${s.companyName}`}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <div className="score-ring score-ring--lg" style={ring(s.score)}><span>{s.score}</span></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: "-0.01em" }}>{s.companyName}</h2>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <span className={`chip ${k.cls}`}>{k.label}</span>
              {s.account && (
                <Link className="chip chip--accent" href={`/accounts/${s.account.id}`}>
                  {s.account.status === "CLIENT" ? "Déjà client" : s.account.status === "PROSPECT" ? "Prospect connu" : "Compte existant"}
                  {d.consultantsInMission > 0 && ` · ${d.consultantsInMission} consultant${d.consultantsInMission > 1 ? "s" : ""} en mission`}
                </Link>
              )}
              {s.siren ? (
                <span className="chip">SIREN trouvé, {CONFIDENCE[s.sirenConfidence ?? "low"]}</span>
              ) : (
                <span className="chip chip--outline">SIREN non trouvé</span>
              )}
              {s.status !== "OPEN" && <span className="chip chip--violet">{STATUS_LABELS[s.status]}{s.status === "SNOOZED" && s.snoozedUntil ? ` jusqu'au ${shortDate(s.snoozedUntil)}` : ""}</span>}
            </div>
          </div>
        </div>
        {open ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
            <details className="popover">
              <summary className="btn btn--secondary">Ignorer…</summary>
              <form action={dismissSignalAction} className="popover-body" style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 220 }}>
                <input type="hidden" name="signalId" value={s.id} />
                <label htmlFor="reason" style={{ fontSize: 13, fontWeight: 600 }}>Motif</label>
                <select id="reason" name="reason" required defaultValue="">
                  <option value="" disabled>Choisis un motif</option>
                  {Object.entries(DISMISS_REASONS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <SubmitButton className="btn btn--danger-ghost btn--sm" pendingLabel="…">Ignorer ce signal</SubmitButton>
              </form>
            </details>
            <form action={snoozeSignalAction}><input type="hidden" name="signalId" value={s.id} /><SubmitButton className="btn btn--secondary" pendingLabel="…">Dans 30 jours</SubmitButton></form>
            <form action={watchSignalAction}><input type="hidden" name="signalId" value={s.id} /><SubmitButton className="btn btn--secondary" pendingLabel="…">{s.status === "WATCHED" ? "Ne plus suivre" : "Suivre"}</SubmitButton></form>
            <form action={convertSignalAction} style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
              <input type="hidden" name="signalId" value={s.id} />
              <SubmitButton className="btn" pendingLabel="Création…">Créer l&apos;opportunité</SubmitButton>
              {willCreate && (
                <span className="small muted" style={{ maxWidth: 260, textAlign: "right" }}>
                  Crée le compte « {s.companyName} » en prospect.
                  {s.siren && (
                    <label style={{ display: "flex", gap: 6, justifyContent: "flex-end", alignItems: "center", marginTop: 4 }}>
                      <input type="checkbox" name="useSiren" defaultChecked={s.sirenConfidence === "high"} /> SIREN {s.siren.replace(/(\d{3})(?=\d)/g, "$1 ")}
                    </label>
                  )}
                </span>
              )}
            </form>
          </div>
        ) : s.status === "CONVERTED" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
            {s.opportunity && <Link className="btn btn--secondary" href={`/opportunities/${s.opportunity.id}`}>Voir l&apos;opportunité</Link>}
            <span className="small muted">Converti par {s.convertedBy?.name ?? "—"} le {shortDate(s.convertedAt)}</span>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
            <form action={reopenSignalAction}><input type="hidden" name="signalId" value={s.id} /><SubmitButton className="btn btn--secondary" pendingLabel="…">Remettre dans la boîte</SubmitButton></form>
            {s.status === "DISMISSED" && <span className="small muted">Ignoré par {s.dismissedBy?.name ?? "—"} · {DISMISS_REASONS[s.dismissReason ?? ""] ?? s.dismissReason}</span>}
          </div>
        )}
      </div>

      <div className="ai-summary" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span>{s.summary}</span>
        {s.summaryEvidence && <span><span className="evidence">{s.summaryEvidence}</span></span>}
      </div>

      {s.kind === "INTERMEDIARY" && <EndClientBlock signalId={s.id} missions={missions} />}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 22 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Pourquoi {s.score}</h3>
          {d.breakdown.map((b) => (
            <div key={b.key} style={{ display: "flex", flexDirection: "column", gap: 5 }} title={b.detail}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span style={{ color: "var(--ink-2)" }}>{b.label} <span className="muted small">· {b.detail}</span></span>
                <span className="num" style={{ fontWeight: 600 }}>{b.points} / {b.max}</span>
              </div>
              <div className="bar" aria-hidden="true"><span style={{ width: `${Math.round((b.points / b.max) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Consultants compatibles</h3>
          {d.compatible.map((c) => {
            const free = c.freeAtStart >= 100 ? { cls: "chip--success", t: d.start ? `Libre en ${monthLabel(d.start).toLowerCase()}` : "Libre" } : c.freeAtStart >= 50 ? { cls: "chip--warning", t: `${c.freeAtStart} % libre` } : c.availableFrom ? { cls: "chip--warning", t: `Libre le ${shortDate(new Date(c.availableFrom))}` } : { cls: "", t: "Staffé" };
            return (
              <div key={c.consultantId} className="fit-row">
                <div className="fit-avatar" aria-hidden="true">{initials(c.name)}</div>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                  <Link href={`/profiles/${c.consultantId}`} style={{ fontSize: 14, fontWeight: 600, color: "var(--ink)" }}>{c.name}</Link>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>{c.skills}{c.inMission ? " · déjà chez ce client" : ""}</span>
                </div>
                <span className={`chip ${free.cls}`}>{free.t}</span>
              </div>
            );
          })}
          {d.compatible.length === 0 && <p className="muted small" style={{ margin: 0 }}>Aucun consultant ne couvre ces compétences à 50 % ou plus.</p>}
          {d.unmapped.length > 0 && <p className="muted small" style={{ margin: 0 }}>Hors catalogue : {d.unmapped.join(", ")}.</p>}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Ce que l&apos;IA a lu, avec ses preuves</h3>
        <div className="table-wrap" style={{ border: "var(--border-soft-w) solid var(--border-soft)", borderRadius: "var(--r-12)" }}>
          <table className="table">
            <thead><tr><th scope="col" style={{ width: "18%" }}>Champ</th><th scope="col" style={{ width: "26%" }}>Valeur extraite</th><th scope="col">Passage de l&apos;offre</th></tr></thead>
            <tbody>
              {d.evidence.map((r) => (
                <tr key={r.field}>
                  <th scope="row" style={{ fontWeight: 500, color: "var(--muted)" }}>{r.field}</th>
                  <td style={{ fontWeight: 600 }}>{r.value}</td>
                  <td><span className="evidence">{r.evidence}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Offres regroupées</h3>
        {d.offers.map((o) => (
          <a key={o.id} className="offer-row" href={o.url} target="_blank" rel="noopener noreferrer">
            <span className={`src-tag src-tag--${o.source}`}>{SOURCE_LABELS[o.source] ?? o.source}</span>
            {o.alsoOn.filter((x) => x !== o.source).map((x) => <span key={x} className={`src-tag src-tag--${x}`} title="Même offre publiée sur cette source">{SOURCE_LABELS[x] ?? x}</span>)}
            <span style={{ flex: 1, fontSize: 14, fontWeight: 500 }}>{o.title}</span>
            <span style={{ fontSize: 12, color: "var(--muted)", whiteSpace: "nowrap" }}>{[o.location, shortDate(o.publishedAt)].filter(Boolean).join(" · ")}</span>
          </a>
        ))}
      </div>

      <div className="ai-footer">
        <span>
          Analysé le {dateTime(s.updatedAt)} · <span className="mono">{s.model === "fake-llm" ? "mode démonstration" : s.model ?? "—"}</span> · {s.promptVersion}
        </span>
        <span>Une erreur ? « Ignorer » avec un motif améliore la veille.</span>
      </div>
    </article>
  );
}

function EndClientBlock({ signalId, missions }: { signalId: string; missions: MissionView[] }) {
  return (
    <section className="end-client" aria-label="Client final probable" style={{ display: "flex", flexDirection: "column", gap: 12, border: "1px solid var(--border-soft)", borderRadius: "var(--r-14)", padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Client final probable</h3>
        <span className="muted small">Propositions de l&apos;IA, avec leurs preuves : rien n&apos;est retenu sans ta confirmation.</span>
      </div>
      {missions.map((m) => (
        <div key={m.key} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {missions.length > 1 && <span className="small muted">Mission : {m.postings.map((p) => p.title).join(" · ")}</span>}
          {m.guesses.length === 0 && (
            <p className="small" style={{ margin: 0 }}>
              <strong>Pas assez d&apos;indices dans l&apos;offre.</strong>{" "}
              <span className="muted">{m.clues.length ? `Indices trouvés : ${m.clues.join(", ")}.` : "Aucun indice sur le client (secteur, site, taille…)."}{m.rejected ? ` ${m.rejected} proposition${m.rejected > 1 ? "s" : ""} écartée${m.rejected > 1 ? "s" : ""}.` : ""}</span>
            </p>
          )}
          {m.guesses.map((g) => (
            <div key={g.id} className="fit-row" style={{ alignItems: "flex-start" }}>
              <div className="score-ring" style={ring(g.score)}><span>{g.score}</span></div>
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {g.accountId ? <Link href={`/accounts/${g.accountId}`} style={{ fontSize: 14, fontWeight: 600 }}>{g.companyName}</Link> : <span style={{ fontSize: 14, fontWeight: 600 }}>{g.companyName}</span>}
                  <span className="chip" style={{ fontSize: 11, padding: "2px 8px" }}>{g.methodLabel}</span>
                  {g.status === "CONFIRMED" && <span className="chip chip--success" style={{ fontSize: 11, padding: "2px 8px" }}>Confirmé{g.decidedBy ? ` par ${g.decidedBy}` : ""}</span>}
                </div>
                {g.evidence.slice(0, 4).map((e, i) => (
                  <span key={i} className="small" style={{ color: "var(--ink-2)" }}>
                    {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer" className="evidence">{e.text}</a> : <span className="evidence">{e.text}</span>}
                  </span>
                ))}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end", alignItems: "flex-start" }}>
                {g.status === "PROPOSED" && (
                  <>
                    <form action={rejectEndClientAction}><input type="hidden" name="signalId" value={signalId} /><input type="hidden" name="guessId" value={g.id} /><SubmitButton className="btn btn--secondary btn--sm" pendingLabel="…">Pas lui</SubmitButton></form>
                    <form action={confirmEndClientAction}><input type="hidden" name="signalId" value={signalId} /><input type="hidden" name="guessId" value={g.id} /><SubmitButton className="btn btn--sm" pendingLabel="…">C&apos;est lui</SubmitButton></form>
                  </>
                )}
                {g.status === "CONFIRMED" && (g.opportunityId ? (
                  <Link className="btn btn--secondary btn--sm" href={`/opportunities/${g.opportunityId}`}>Voir l&apos;opportunité</Link>
                ) : (
                  <form action={convertEndClientAction} style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                    <input type="hidden" name="signalId" value={signalId} />
                    <input type="hidden" name="guessId" value={g.id} />
                    <SubmitButton className="btn btn--sm" pendingLabel="Création…">Créer l&apos;opportunité chez {g.companyName}</SubmitButton>
                    {!g.accountId && g.siren && (
                      <label className="small muted" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <input type="checkbox" name="useSiren" defaultChecked /> SIREN {g.siren.replace(/(\d{3})(?=\d)/g, "$1 ")}
                      </label>
                    )}
                  </form>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
