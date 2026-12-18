import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { loadRenewals } from "@/lib/radar/view";
import { SOURCE_LABELS } from "@/lib/radar/labels";

export const dynamic = "force-dynamic";

const day = (s: string | null) => (s ? new Date(`${s.slice(0, 10)}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "—");
const eur = (n: number | null) => (n === null ? "—" : `${Math.round(n).toLocaleString("fr-FR")} €`);
const monthsLeft = (end: string, now: Date) => Math.max(0, Math.round((new Date(`${end}T00:00:00Z`).getTime() - now.getTime()) / (30.44 * 86_400_000)));

export default async function RenewalsPage() {
  await requireRole("ADMIN", "COMMERCIAL");
  const now = new Date();
  const rows = await loadRenewals(now, 18);
  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/radar">Radar SAP</Link> / Renouvellements</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Renouvellements</h1>
          <p className="page-sub" style={{ margin: 0 }}>Marchés publics SAP attribués qui arrivent à échéance dans les 18 prochains mois : la remise en concurrence approche.</p>
        </div>
      </header>
      <section className="card card--flush" aria-label="Marchés arrivant à échéance">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Acheteur</th><th>Objet</th><th>Titulaire</th><th className="r">Montant</th><th>Fin</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.factId}>
                  <td>{r.accountId ? <Link href={`/accounts/${r.accountId}?tab=radar`}><strong>{r.buyer}</strong></Link> : <><strong>{r.buyer}</strong><div className="muted small"><Link href="/radar/resolve">à rattacher</Link></div></>}</td>
                  <td className="small">{r.object}</td>
                  <td className="small">{r.holder ?? "—"}{r.holderSiren && <div className="muted">SIREN {r.holderSiren}</div>}</td>
                  <td className="r num">{eur(r.amount)}</td>
                  <td><strong>{day(r.end)}</strong><div className="muted small">dans {monthsLeft(r.end, now)} mois{r.start ? ` · depuis ${day(r.start)}` : ""}</div></td>
                  <td>{r.url && <a className="small" href={r.url} target="_blank" rel="noopener noreferrer">{SOURCE_LABELS[r.source as keyof typeof SOURCE_LABELS] ?? r.source}</a>}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={6} className="muted">Aucun marché SAP connu n&apos;arrive à échéance dans les 18 mois.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
