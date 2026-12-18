"use client";

import { useActionState, useMemo, useState } from "react";
import { saveReportAction, type GridState } from "./actions";

export type GridDay = { iso: string; dayNum: number; dow: string; off: boolean; holiday: string | null };
export type GridRow = {
  key: string; // "BILLABLE:<staffingId>" | "INTERNAL" | "ABSENCE"
  kind: "BILLABLE" | "INTERNAL" | "ABSENCE";
  staffingId: string | null;
  label: string;
  sub?: string;
  allowed: string[] | null; // jours couverts par le staffing ; null = tous
};
export type GridEntry = { date: string; kind: GridRow["kind"]; staffingId: string | null; days: number };

const cellKey = (rowKey: string, iso: string) => `${rowKey}|${iso}`;
const rowKeyOf = (e: GridEntry) => (e.kind === "BILLABLE" ? `BILLABLE:${e.staffingId}` : e.kind);
const show = (v: number) => (v === 0 ? "" : v === 0.5 ? "½" : "1");
const NEXT: Record<number, number> = { 0: 0.5, 0.5: 1, 1: 0 };
const fmtDays = (n: number) => String(n).replace(".", ",");
const frDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

/** Grille d'un compte rendu : une case cycle 0 → ½ → 1. Remontée à chaque changement côté serveur (prop `version`). */
function Grid({
  days, rows, initial, editable, onChange,
}: {
  days: GridDay[]; rows: GridRow[]; initial: GridEntry[]; editable: boolean;
  onChange: (cells: Map<string, number>) => void;
}) {
  const [cells, setCells] = useState(() => {
    const m = new Map<string, number>();
    for (const e of initial) m.set(cellKey(rowKeyOf(e), e.date), e.days);
    return m;
  });
  const dayTotal = (iso: string) => rows.reduce((s, r) => s + (cells.get(cellKey(r.key, iso)) ?? 0), 0);
  const rowTotal = (r: GridRow) => days.reduce((s, d) => s + (cells.get(cellKey(r.key, d.iso)) ?? 0), 0);

  const toggle = (r: GridRow, d: GridDay) => {
    const k = cellKey(r.key, d.iso);
    const next = new Map(cells);
    const v = NEXT[cells.get(k) ?? 0];
    if (v === 0) next.delete(k); else next.set(k, v);
    setCells(next);
    onChange(next);
  };

  return (
    <div className="activity-grid-wrap">
      <table className="activity-grid">
        <thead>
          <tr>
            <th className="rowhead">Ligne</th>
            {days.map((d) => (
              <th key={d.iso} className={d.off ? "off" : undefined} title={d.holiday ?? undefined}>
                <span className="dow">{d.dow}</span>{d.dayNum}
              </th>
            ))}
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={`kind-${r.kind}`}>
              <th className="rowhead" scope="row">
                {r.label}
                {r.sub && <span className="muted small"> {r.sub}</span>}
              </th>
              {days.map((d) => {
                const allowed = r.allowed === null || r.allowed.includes(d.iso);
                const v = cells.get(cellKey(r.key, d.iso)) ?? 0;
                const cls = [d.off ? "off" : "", v ? `v${v === 1 ? "1" : "h"}` : "", allowed ? "" : "na"].join(" ").trim();
                return (
                  <td key={d.iso} className={cls}>
                    {editable && allowed ? (
                      <button type="button" aria-label={`${r.label}, ${frDate(d.iso)} : ${v ? fmtDays(v) + " jour" : "vide"}`} onClick={() => toggle(r, d)}>
                        {show(v)}
                      </button>
                    ) : (
                      <span>{show(v)}</span>
                    )}
                  </td>
                );
              })}
              <td className="total">{fmtDays(rowTotal(r))}</td>
            </tr>
          ))}
          <tr className="daytotal">
            <th className="rowhead" scope="row">Total du jour</th>
            {days.map((d) => {
              const t = dayTotal(d.iso);
              return <td key={d.iso} className={[d.off ? "off" : "", t > 1 ? "over" : ""].join(" ").trim()}>{t ? fmtDays(t) : ""}</td>;
            })}
            <td className="total">{fmtDays(rows.reduce((s, r) => s + rowTotal(r), 0))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function ActivityForm({
  month, consultantId, days, rows, initial, editable, version, comment, workingDays,
}: {
  month: string; consultantId: string | null; days: GridDay[]; rows: GridRow[]; initial: GridEntry[];
  editable: boolean; version: string; comment: string; workingDays: number;
}) {
  const [state, action, pending] = useActionState<GridState, FormData>(saveReportAction, null);
  const initialCells = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of initial) m.set(cellKey(rowKeyOf(e), e.date), e.days);
    return m;
  }, [initial]);
  const [cells, setCells] = useState(initialCells);
  const [seen, setSeen] = useState(version);
  if (seen !== version) { setSeen(version); setCells(initialCells); } // données serveur rechargées

  const payload = JSON.stringify(
    [...cells.entries()].map(([k, v]) => {
      const [rowKey, date] = k.split("|");
      const row = rows.find((r) => r.key === rowKey)!;
      return { date, kind: row.kind, staffingId: row.staffingId, days: v };
    }),
  );
  const declared = [...cells.values()].reduce((s, v) => s + v, 0);

  return (
    <form action={action}>
      <input type="hidden" name="month" value={month} />
      {consultantId && <input type="hidden" name="consultantId" value={consultantId} />}
      <input type="hidden" name="entries" value={payload} />

      <p className="small" style={{ margin: "0 0 10px" }}>
        <strong>{fmtDays(declared)}</strong> jour(s) déclaré(s) pour <strong>{workingDays}</strong> jours ouvrés dans le mois.
      </p>

      {state && !state.ok && (
        <div className="error-box" role="alert">
          {state.errors.length === 1 ? state.errors[0] : <ul style={{ margin: 0, paddingLeft: 18 }}>{state.errors.slice(0, 8).map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      )}
      {state?.ok && (
        <div className="notice-box" role="status">
          {state.message}
          {state.manualDates && state.manualDates.length > 0 && (
            <div className="small" style={{ marginTop: 6 }}>
              Plusieurs missions ce jour-là : à saisir à la main —{" "}
              {state.manualDates.map((d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" })).join(", ")}
            </div>
          )}
        </div>
      )}

      <Grid key={version} days={days} rows={rows} initial={initial} editable={editable} onChange={setCells} />

      {editable && (
        <>
          <label htmlFor="comment">Commentaire (facultatif)</label>
          <input id="comment" name="comment" defaultValue={comment} key={`c-${version}`} />
          <div className="row mt">
            <button type="submit" name="intent" value="prefill" className="secondary" disabled={pending}>Remplir mes jours ouvrés</button>
            <button type="submit" name="intent" value="save" className="secondary" disabled={pending}>Enregistrer</button>
            <button type="submit" name="intent" value="submit" disabled={pending}>Soumettre</button>
          </div>
          <p className="muted small mt">
            Cliquez sur une case pour passer de vide à ½ puis 1 jour. « Remplir mes jours ouvrés » complète les jours
            vides d&apos;après vos staffings ; « Soumettre » enregistre et envoie le compte rendu à validation.
          </p>
        </>
      )}
    </form>
  );
}
