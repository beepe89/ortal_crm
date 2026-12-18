"use client";

import Link from "next/link";
import { useState } from "react";
import { bulkValidateAction } from "./actions";

// Présentation de screens/activity-admin (docs/design) : sélection et validation en masse.

export type BoardRow = {
  consultantId: string;
  reportId: string | null;
  name: string;
  sub: string;
  status: { label: string; chip: string };
  submitted: boolean; // sélectionnable pour la validation en masse
  billable: string | null;
  other: string | null;
  check: { text: string; tone: "ok" | "warning" | "block" | "none"; count: number; detail: string };
  submittedAt: string | null;
  href: string; // ouvre la carte de détail
};

export function AdminBoard({
  month,
  rows,
  selectedId,
  totalBillable,
  totalCount,
  header,
  extraAction,
  filters,
  aside,
}: {
  month: string;
  rows: BoardRow[];
  selectedId: string | null;
  totalBillable: string;
  totalCount: number;
  header: React.ReactNode; // eyebrow, titre, navigation de mois
  extraAction?: React.ReactNode;
  filters: React.ReactNode;
  aside: React.ReactNode;
}) {
  const [checked, setChecked] = useState<Set<string>>(
    () => new Set(rows.filter((r) => r.submitted && r.reportId).map((r) => r.reportId!)),
  );
  const selectable = rows.filter((r) => r.submitted && r.reportId).map((r) => r.reportId!);
  const allChecked = selectable.length > 0 && selectable.every((id) => checked.has(id));
  const toggle = (id: string) => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  };
  const ids = selectable.filter((id) => checked.has(id));

  return (
    <>
      <header className="page-head">
        {header}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          {extraAction}
          <a className="btn btn--secondary" href={`/activity/export?month=${month}`}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
            </svg>
            Exporter en XLSX
          </a>
          <form action={bulkValidateAction}>
            <input type="hidden" name="month" value={month} />
            <input type="hidden" name="reportIds" value={ids.join(",")} />
            <button type="submit" className="btn" disabled={ids.length === 0}>Valider la sélection ({ids.length})</button>
          </form>
        </div>
      </header>

      {filters}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
        <section className="card card--flush" style={{ flex: "999 1 640px", minWidth: 0 }}>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "5%" }}>
                    <input
                      type="checkbox"
                      aria-label="Sélectionner tous les comptes rendus soumis"
                      checked={allChecked}
                      disabled={selectable.length === 0}
                      onChange={() => setChecked(allChecked ? new Set() : new Set(selectable))}
                    />
                  </th>
                  <th scope="col" style={{ width: "25%" }}>Consultant</th>
                  <th scope="col" style={{ width: "14%" }}>Statut</th>
                  <th scope="col" className="r" style={{ width: "12%" }}>Facturable</th>
                  <th scope="col" className="r" style={{ width: "12%", whiteSpace: "nowrap" }}>Interne, abs.</th>
                  <th scope="col" style={{ width: "22%" }}>Contrôles</th>
                  <th scope="col" style={{ width: "10%" }}>Soumis</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.consultantId} aria-selected={r.consultantId === selectedId ? true : undefined}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Sélectionner ${r.name}`}
                        disabled={!r.submitted || !r.reportId}
                        checked={!!r.reportId && checked.has(r.reportId)}
                        onChange={() => r.reportId && toggle(r.reportId)}
                      />
                    </td>
                    <th scope="row" style={{ fontWeight: 600 }}>
                      <Link href={r.href} style={{ color: "inherit", display: "flex", flexDirection: "column", gap: 2 }}>
                        <span>{r.name}</span>
                        <span title={r.sub} style={{ fontSize: 12, fontWeight: 400, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 170 }}>{r.sub}</span>
                      </Link>
                    </th>
                    <td><span className={`chip ${r.status.chip}`}>{r.status.label}</span></td>
                    <td className="r num" style={r.billable === null ? { color: "var(--muted-faint)" } : undefined}>{r.billable ?? "—"}</td>
                    <td className="r num" style={{ color: r.other === null ? "var(--muted-faint)" : "var(--muted)" }}>{r.other ?? "—"}</td>
                    <td>
                      {r.check.tone === "ok" && <span style={{ fontSize: 12, color: "var(--success-ink)", fontWeight: 600 }}>{r.check.text}</span>}
                      {(r.check.tone === "warning" || r.check.tone === "block") && (
                        <span className={`chip ${r.check.tone === "block" ? "chip--danger" : "chip--warning"}`} title={r.check.detail}>
                          {r.check.text}{r.check.count > 1 ? ` · +${r.check.count - 1}` : ""}
                        </span>
                      )}
                      {r.check.tone === "none" && <span style={{ fontSize: 12, color: "var(--muted)" }}>{r.check.text}</span>}
                    </td>
                    <td style={{ fontSize: 13, color: r.submittedAt ? "var(--muted)" : "var(--muted-faint)" }}>{r.submittedAt ?? "—"}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={7} className="muted">Aucun consultant pour ce filtre.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="table-foot">
            <span>{rows.length} sur {totalCount} consultants</span>
            <span>Total facturable du mois : <strong className="num" data-testid="total-billable">{totalBillable}</strong> j</span>
          </div>
        </section>

        <aside style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>{aside}</aside>
      </div>
    </>
  );
}
