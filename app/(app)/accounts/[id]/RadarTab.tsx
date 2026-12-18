import Link from "next/link";
import { Sparkline } from "@/components/Sparkline";
import { SubmitButton } from "@/components/SubmitButton";
import { FACT_LABELS, PHASE_LABELS, SOURCE_LABELS, TRIGGER_LABELS, factLine } from "@/lib/radar/labels";
import type { loadAccountRadar } from "@/lib/radar/view";
import { toggleWatchAction } from "../../radar/actions";
import { startLeadAction } from "../../leads/actions";

const day = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "—");
const eur = (n: number | null) => (n === null ? null : `${Math.round(n).toLocaleString("fr-FR")} €`);
const heatClass = (h: number) => (h >= 75 ? "heat heat--hot" : h >= 50 ? "heat heat--warm" : "heat");

/** Source links of a picture line: « 1 », « 2 »… pointing at the evidence in the timeline. */
function Sources({ ids, order }: { ids: string[]; order: Map<string, number> }) {
  return (
    <span className="small muted" style={{ whiteSpace: "nowrap" }}>
      {ids.map((id) => <a key={id} href={`#ev-${id}`} className="chip" style={{ fontSize: 10, padding: "0 6px", marginLeft: 3 }} title="Voir l'élément">{order.get(id) ?? "?"}</a>)}
    </span>
  );
}

export function RadarTab({ accountId, d, files, canLead }: { accountId: string; d: NonNullable<Awaited<ReturnType<typeof loadAccountRadar>>>; files: { id: string; status: string; createdAt: Date }[]; canLead: boolean }) {
  const p = d.picture;
  // evidence numbered from the oldest, so references stay stable when new evidence arrives
  const order = new Map([...d.evidences].reverse().map((e, i) => [e.id, i + 1]));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <section className="card" aria-label="Chaleur" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span className={heatClass(d.heat ?? 0)} style={{ fontSize: 20, height: 40, minWidth: 56 }}>{d.heat ?? "—"}</span>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <strong>Chaleur du compte</strong>
              <span className="muted small">Mise à jour le {day(d.updatedAt)}{d.size ? ` · taille ${d.size}` : ""}</span>
            </div>
            <Sparkline values={d.history} width={120} height={30} label="Chaleur sur 12 semaines" />
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <form action={toggleWatchAction}>
              <input type="hidden" name="accountId" value={accountId} />
              <SubmitButton className={`btn ${d.watched ? "btn--secondary" : ""}`} pendingLabel="…">{d.watched ? "Ne plus suivre" : "Suivre"}</SubmitButton>
            </form>
            {canLead && (
              <form action={startLeadAction}>
                <input type="hidden" name="accountId" value={accountId} />
                <SubmitButton className="btn btn--secondary" pendingLabel="Lancement…">Préparer le dossier</SubmitButton>
              </form>
            )}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
          {d.breakdown.map((b) => (
            <div key={b.key} style={{ display: "flex", flexDirection: "column", gap: 4 }} title={b.detail}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span>{b.label}</span><span className="num" style={{ fontWeight: 600 }}>{b.points} / {b.max}</span></div>
              <div className="bar" aria-hidden="true"><span style={{ width: `${b.max ? Math.round((b.points / b.max) * 100) : 0}%` }} /></div>
              <span className="muted small">{b.detail}</span>
            </div>
          ))}
        </div>
      </section>

      {files.length > 0 && (
        <p className="small" style={{ margin: 0 }}>
          Dossiers : {files.map((f, i) => <span key={f.id}>{i ? " · " : ""}<Link href={`/leads/${f.id}`}>{day(f.createdAt)} ({({ DRAFT: "brouillon", REVIEWED: "relu", CONVERTED: "converti", DISCARDED: "écarté" } as Record<string, string>)[f.status]})</Link></span>)}
        </p>
      )}

      {p && (
        <section className="card" aria-label="Portrait SAP" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ margin: 0 }}>Portrait SAP</h2>
          <p className="small" style={{ margin: 0 }}><strong>Pression de migration :</strong> {p.pressure.label}.</p>
          {p.contradictions.length > 0 && <div className="banner banner--warning"><span>À vérifier : {p.contradictions.join(" ")}</span></div>}
          <table className="table">
            <tbody>
              {p.installedBase.map((b) => (
                <tr key={b.product}><th scope="row" style={{ width: 180 }}>{b.status === "planned" ? "Prévu" : "En place"}</th><td><strong>{b.product}</strong>{b.version ? ` ${b.version}` : ""} <span className="muted small">· confiance {Math.round(b.confidence * 100)} %</span></td><td className="r"><Sources ids={b.evidenceIds} order={order} /></td></tr>
              ))}
              {p.project && <tr><th scope="row">Projet</th><td><strong>{p.project.label}</strong>{p.project.startDate ? ` · démarrage ${p.project.startDate}` : ""}{p.project.endDate ? ` · fin ${p.project.endDate}` : ""}</td><td className="r"><Sources ids={p.project.evidenceIds} order={order} /></td></tr>}
              {p.integrators.map((i) => <tr key={i.partner}><th scope="row">Intégrateur</th><td>{i.partner}{i.role ? ` (${i.role})` : ""}</td><td className="r"><Sources ids={i.evidenceIds} order={order} /></td></tr>)}
              {p.contracts.map((c, i) => <tr key={i}><th scope="row">Contrat public</th><td>{[c.object, eur(c.amount), c.end ? `fin ${day(c.end)}` : null, c.holder ?? (c.holderSiren ? `titulaire ${c.holderSiren}` : null)].filter(Boolean).join(" · ")}</td><td className="r"><Sources ids={c.evidenceIds} order={order} /></td></tr>)}
              {p.openRoles.map((r, i) => <tr key={i}><th scope="row">Recrute</th><td>{[r.module, r.role, r.contractType].filter(Boolean).join(" · ")}</td><td className="r"><Sources ids={r.evidenceIds} order={order} /></td></tr>)}
              {p.triggers.map((t) => <tr key={t.trigger}><th scope="row">Événement</th><td>{TRIGGER_LABELS[t.trigger] ?? t.trigger}</td><td className="r"><Sources ids={t.evidenceIds} order={order} /></td></tr>)}
            </tbody>
          </table>
          <p className="muted small" style={{ margin: 0 }}>Horizons : fin de la maintenance standard d&apos;ECC fin 2027, maintenance étendue jusqu&apos;à fin 2030, option jusqu&apos;en 2033.</p>
        </section>
      )}

      <section className="card" aria-label="Chronologie" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 style={{ margin: 0 }}>Chronologie</h2>
        {d.evidences.length === 0 && <p className="muted" style={{ margin: 0 }}>Aucun élément rattaché à ce compte.</p>}
        <ol className="timeline">
          {d.evidences.map((e) => (
            <li key={e.id} id={`ev-${e.id}`}>
              <time dateTime={e.publishedAt.toISOString()}>{day(e.publishedAt)}</time>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <span className="chip" style={{ fontSize: 11, padding: "1px 7px" }}>{order.get(e.id)} · {SOURCE_LABELS[e.source]}</span>
                  {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>{e.title}</a> : <strong>{e.title}</strong>}
                </div>
                {e.facts.map((f) => (
                  <span key={f.id} className="small"><span className="muted">{FACT_LABELS[f.type]} : {factLine(f.type, f.data as Record<string, unknown>)}</span> <span className="evidence">{f.quote}</span></span>
                ))}
                <span className="muted small">{e.licence}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <p className="muted small" style={{ margin: 0 }}>Les phases suivent la nomenclature du radar ({Object.values(PHASE_LABELS).join(", ").toLowerCase()}). <Link href="/radar">Retour au radar</Link></p>
    </div>
  );
}
