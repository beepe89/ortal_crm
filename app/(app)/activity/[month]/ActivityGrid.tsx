"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { saveReportAction, type GridState } from "./actions";
import type { Finding } from "@/lib/activity-checks";

// Présentation de screens/activity (docs/design). La logique métier reste dans l'action serveur.

export type GridDay = { iso: string; dayNum: number; letter: string; weekend: boolean; holiday: string | null };
export type GridRow = {
  key: string; // "BILLABLE:<staffingId>" | "INTERNAL" | "ABSENCE"
  kind: "BILLABLE" | "INTERNAL" | "ABSENCE";
  staffingId: string | null;
  name: string;
  sub: string;
  allowed: string[] | null; // jours couverts par le staffing ; null = tous
};
export type GridEntry = { date: string; kind: GridRow["kind"]; staffingId: string | null; days: number };
export type Banner = { tone: "violet" | "success" | "warning" | "danger"; strong: string; text: string };

const cellKey = (rowKey: string, iso: string) => `${rowKey}|${iso}`;
const rowKeyOf = (e: GridEntry) => (e.kind === "BILLABLE" ? `BILLABLE:${e.staffingId}` : e.kind);
const label = (v: number) => (v === 1 ? "1" : v === 0.5 ? "½" : "");
// Référence : clic vide → 1 → ½ → vide
const NEXT: Record<number, number> = { 0: 1, 1: 0.5, 0.5: 0 };
const fmt = (n: number) => String(n).replace(".", ",");

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d={dir === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
    </svg>
  );
}

export function ActivityReportView(props: {
  month: string;
  monthName: string; // "décembre"
  title: string; // "Décembre 2026"
  eyebrow: string;
  status: { label: string; chip: string };
  prevHref: string;
  nextHref: string;
  banners: Banner[];
  consultantId: string | null;
  days: GridDay[];
  rows: GridRow[];
  initial: GridEntry[];
  editable: boolean;
  version: string;
  comment: string;
  previous: { title: string; status: string; statusTone: string; detail: string } | null;
  /** C1–C6 findings of the report as saved (server side). */
  findings: Finding[];
}) {
  const { days, rows, initial, editable, version } = props;
  const [state, action, pending] = useActionState<GridState, FormData>(saveReportAction, null);

  const initialCells = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of initial) m.set(cellKey(rowKeyOf(e), e.date), e.days);
    return m;
  }, [initial]);
  const [cells, setCells] = useState(initialCells);
  const [seen, setSeen] = useState(version);
  if (seen !== version) {
    // données rechargées après une action serveur
    setSeen(version);
    setCells(initialCells);
  }

  const get = (rowKey: string, iso: string) => cells.get(cellKey(rowKey, iso)) ?? 0;
  const dayTotal = (iso: string) => rows.reduce((s, r) => s + get(r.key, iso), 0);
  const rowTotal = (r: GridRow) => days.reduce((s, d) => s + get(r.key, d.iso), 0);
  const isOff = (d: GridDay) => d.weekend || d.holiday !== null;

  const working = days.filter((d) => !isOff(d));
  const emptyDays = working.filter((d) => dayTotal(d.iso) === 0);
  const overDays = days.filter((d) => dayTotal(d.iso) > 1);
  const billable = rows.filter((r) => r.kind === "BILLABLE").reduce((s, r) => s + rowTotal(r), 0);
  const other = rows.filter((r) => r.kind !== "BILLABLE").reduce((s, r) => s + rowTotal(r), 0);
  const blocked = overDays.length > 0;

  const toggle = (r: GridRow, d: GridDay) => {
    const k = cellKey(r.key, d.iso);
    const next = new Map(cells);
    const v = NEXT[get(r.key, d.iso)];
    if (v === 0) next.delete(k);
    else next.set(k, v);
    setCells(next);
  };

  const payload = JSON.stringify(
    [...cells.entries()].map(([k, v]) => {
      const [rowKey, date] = k.split("|");
      const row = rows.find((r) => r.key === rowKey)!;
      return { date, kind: row.kind, staffingId: row.staffingId, days: v };
    }),
  );

  // Contrôles: live C1 on the grid being edited, then the C2–C6 findings of the last save (server side)
  const serverFindings = (state && "findings" in state && state.findings ? state.findings : props.findings).filter((f) => f.code !== "C1");
  const checks: { tone: "danger" | "warning" | "success"; tag: string; text: string }[] = [];
  if (state && !state.ok) state.errors.filter((e) => !serverFindings.some((f) => f.message === e)).slice(0, 6).forEach((e) => checks.push({ tone: "danger", tag: "Refusé", text: e }));
  overDays.forEach((d) =>
    checks.push({ tone: "danger", tag: "Bloquant", text: `Plus d’une journée déclarée le ${d.dayNum} ${props.monthName}. Corrige ce jour pour pouvoir soumettre.` }),
  );
  serverFindings.forEach((f) => checks.push({ tone: f.severity === "block" ? "danger" : "warning", tag: f.severity === "block" ? "Bloquant" : "À vérifier", text: f.message }));
  if (state?.ok && state.manualDates?.length) {
    checks.push({
      tone: "warning",
      tag: "À saisir",
      text: `Plusieurs missions ce jour-là : à saisir à la main — ${state.manualDates.map((d) => Number(d.slice(8))).join(", ")} ${props.monthName}.`,
    });
  }
  if (emptyDays.length && props.status.chip !== "chip--success" && !serverFindings.some((f) => f.code === "C5")) {
    checks.push({
      tone: "warning",
      tag: "À vérifier",
      text: `${emptyDays.length} jour${emptyDays.length > 1 ? "s" : ""} ouvré${emptyDays.length > 1 ? "s" : ""} sans saisie : ${emptyDays.map((d) => d.dayNum).join(", ")} ${props.monthName}. Tu peux soumettre quand même, Ortal le verra.`,
    });
  }
  if (!checks.length) checks.push({ tone: "success", tag: "OK", text: "Aucune alerte : chaque jour ouvré est renseigné et aucun jour ne dépasse 1." });

  return (
    <form action={action} id="activity-form" style={{ display: "contents" }}>
      <input type="hidden" name="month" value={props.month} />
      {props.consultantId && <input type="hidden" name="consultantId" value={props.consultantId} />}
      <input type="hidden" name="entries" value={payload} />

      <header className="page-head" style={{ alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ display: "flex", gap: 4 }}>
            <Link className="btn btn--secondary icon-btn" href={props.prevHref} aria-label="Mois précédent"><Chevron dir="left" /></Link>
            <Link className="btn btn--secondary icon-btn" href={props.nextHref} aria-label="Mois suivant"><Chevron dir="right" /></Link>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span className="eyebrow">{props.eyebrow}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <h1>{props.title}</h1>
              <span className={`chip ${props.status.chip}`} style={{ padding: "4px 10px" }}>{props.status.label}</span>
            </div>
          </div>
        </div>
        {editable && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <button type="submit" name="intent" value="prefill" className="btn btn--ai" disabled={pending}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
                <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
              </svg>
              Remplir mes jours ouvrés
            </button>
            <button type="submit" name="intent" value="save" className="btn btn--secondary" disabled={pending}>Enregistrer</button>
            <button type="submit" name="intent" value="submit" className="btn" disabled={pending || blocked} title={blocked ? "Corrige les contrôles bloquants pour soumettre" : undefined}>
              Soumettre à Ortal
            </button>
          </div>
        )}
      </header>

      {props.banners.map((b) => (
        <div key={b.strong} className={`banner banner--${b.tone}`} role={b.tone === "danger" ? "alert" : "status"}>
          <span><strong>{b.strong}</strong> {b.text}</span>
        </div>
      ))}
      {state?.ok && !state.manualDates?.length && (
        <div className="banner banner--success" role="status"><span>{state.message}</span></div>
      )}

      <section className="stat-grid" aria-label="Résumé du mois">
        <div className="stat"><span className="stat-label">Jours ouvrés</span><span className="stat-value">{working.length}</span></div>
        <div className="stat"><span className="stat-label">Jours facturables</span><span className="stat-value" style={{ color: "var(--accent-ink)" }}>{fmt(billable)}</span></div>
        <div className="stat"><span className="stat-label">Interne et absences</span><span className="stat-value">{fmt(other)}</span></div>
        <div className="stat">
          <span className="stat-label">Jours ouvrés sans saisie</span>
          <span className="stat-value" style={{ color: emptyDays.length ? "var(--warning-ink)" : "var(--success-ink)" }}>{emptyDays.length}</span>
        </div>
      </section>

      <section className="card" style={{ padding: "18px 20px", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
          <h2>Saisie par jour</h2>
          <div className="ag-legend">
            {editable && <span>Clic : vide → 1 → ½ → vide</span>}
            <span><i style={{ background: "var(--legend-weekend)" }} aria-hidden="true" />Week-end</span>
            <span><i style={{ background: "var(--legend-holiday)" }} aria-hidden="true" />Férié</span>
          </div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="ag">
            <thead>
              <tr>
                <th scope="col" style={{ width: "19%", textAlign: "left", paddingLeft: 4, fontSize: 12, color: "var(--muted)" }}>Ligne</th>
                {days.map((d) => (
                  <th key={d.iso} scope="col" title={d.holiday ? `${d.holiday}, jour férié` : undefined} className={d.holiday ? "is-holiday" : d.weekend ? "is-weekend" : undefined} style={{ width: `${(73 / days.length).toFixed(2)}%` }}>
                    <span className="ag-day">
                      <span className="ag-day-letter">{d.letter}</span>
                      <span className="ag-day-n">{d.dayNum}</span>
                    </span>
                  </th>
                ))}
                <th scope="col" style={{ width: "8%", fontSize: 12, color: "var(--muted)" }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={`ag-kind-${r.kind}`}>
                  <th scope="row" className="ag-row-head">
                    <div className="ag-row-title">
                      <span className="ag-swatch" aria-hidden="true" />
                      <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                        <span className="ag-row-name" title={r.name}>{r.name}</span>
                        <span className="ag-row-sub">{r.sub}</span>
                      </div>
                    </div>
                  </th>
                  {days.map((d) => {
                    const v = get(r.key, d.iso);
                    const inPeriod = r.allowed === null || r.allowed.includes(d.iso);
                    // weekends and holidays stay greyed; only billable rows accept them (C3 then asks for a comment)
                    const open = editable && inPeriod && (!isOff(d) || r.kind === "BILLABLE");
                    const over = v > 0 && dayTotal(d.iso) > 1;
                    const cls = ["ag-cell", v ? "is-filled" : "", over ? "is-over" : ""].filter(Boolean).join(" ");
                    return (
                      <td key={d.iso} className={d.holiday ? "is-holiday" : d.weekend ? "is-weekend" : undefined}>
                        {open ? (
                          <button
                            type="button"
                            className={cls}
                            onClick={() => toggle(r, d)}
                            aria-label={`${r.name}, ${d.dayNum} ${props.monthName} : ${v ? fmt(v) + " jour" : "vide"}`}
                          >
                            {label(v)}
                          </button>
                        ) : v > 0 ? (
                          <span className={cls}>{label(v)}</span>
                        ) : null}
                      </td>
                    );
                  })}
                  <td className="ag-total">{fmt(rowTotal(r))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 20, alignItems: "start" }}>
        <section className="card" style={{ padding: "18px 20px", gap: 10 }} aria-live="polite">
          <h2>Contrôles</h2>
          {checks.map((k, i) => (
            <div key={i} className={`check check--${k.tone}`}>
              <span className="check-tag">{k.tag}</span>
              <span>{k.text}</span>
            </div>
          ))}
        </section>
        <section className="card" style={{ padding: "18px 20px", gap: 10 }}>
          <label htmlFor="comment" className="field-label" style={{ fontSize: 16, margin: 0, color: "var(--ink)" }}>Commentaire pour Ortal</label>
          {editable ? (
            <textarea
              id="comment"
              name="comment"
              key={`c-${version}`}
              defaultValue={props.comment}
              className="textarea"
              placeholder="Une précision sur ce mois (astreinte, jour travaillé un samedi…)"
            />
          ) : (
            <p id="comment" className="muted" style={{ margin: 0 }}>{props.comment || "Aucun commentaire."}</p>
          )}
          {props.previous && (
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13, color: "var(--muted)", paddingTop: 4, borderTop: "1px solid var(--border-soft)" }}>
              <span>{props.previous.title}</span>
              <span>
                <span style={{ color: props.previous.statusTone, fontWeight: 600 }}>{props.previous.status}</span> {props.previous.detail}
              </span>
            </div>
          )}
        </section>
      </div>
    </form>
  );
}
