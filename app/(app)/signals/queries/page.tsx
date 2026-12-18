import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { SubmitButton } from "@/components/SubmitButton";
import { SOURCE_LABELS, marketDemo, selectedSources } from "@/lib/market/sources";
import { deleteWatchQueryAction, saveWatchQueryAction } from "./actions";

export const dynamic = "force-dynamic";
const CONTRACTS = ["CDI", "CDD", "Mission / freelance"];

export default async function WatchQueriesPage({ searchParams }: { searchParams: Promise<{ edit?: string; error?: string; saved?: string; deleted?: string }> }) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const queries = await prisma.watchQuery.findMany({ orderBy: { createdAt: "asc" } });
  const editing = sp.edit ? queries.find((q) => q.id === sp.edit) : undefined;

  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/signals">Signaux IA</Link> / Requêtes de veille</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Requêtes de veille</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            Chaque matin à 6 h, chaque requête active interroge{" "}
            {selectedSources().map((s) => `${SOURCE_LABELS[s.name]}${s.mode() === "live" ? "" : marketDemo() ? " (démonstration)" : " (en attente de la clé d'API)"}`).join(" et ") || "aucune source"}.
          </p>
        </div>
        <Link className="btn btn--secondary" href="/admin/jobs?job=market_watch#market_watch">Journal des exécutions</Link>
      </header>
      {sp.error && <div className="banner banner--danger" role="alert"><span>{sp.error}</span></div>}
      {sp.saved && <div className="banner banner--success" role="status"><span>Requête enregistrée.</span></div>}
      {sp.deleted && <div className="banner banner--success" role="status"><span>Requête supprimée.</span></div>}

      <section className="card card--flush">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Nom</th><th>Mots-clés</th><th>Lieu</th><th>Contrats</th><th>Statut</th><th /></tr></thead>
            <tbody>
              {queries.map((q) => (
                <tr key={q.id}>
                  <th scope="row" style={{ fontWeight: 600 }}>{q.label}</th>
                  <td className="mono small">{q.keywords}</td>
                  <td>{q.location ?? "France entière"}</td>
                  <td>{q.contractTypes.length ? q.contractTypes.join(", ") : "Tous"}</td>
                  <td><span className={`chip ${q.active ? "chip--success" : ""}`}>{q.active ? "Active" : "En pause"}</span></td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <Link href={`/signals/queries?edit=${q.id}#form`} style={{ fontSize: 13, fontWeight: 600, marginRight: 12 }}>Modifier</Link>
                    <form action={deleteWatchQueryAction} style={{ display: "inline" }}>
                      <input type="hidden" name="id" value={q.id} />
                      <SubmitButton className="btn btn--danger-ghost btn--sm" pendingLabel="…">Supprimer</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
              {queries.length === 0 && <tr><td colSpan={6} className="muted">Aucune requête : la veille ne collecte rien.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" id="form" style={{ maxWidth: 640 }}>
        <h2>{editing ? `Modifier « ${editing.label} »` : "Nouvelle requête"}</h2>
        <form action={saveWatchQueryAction} key={editing?.id ?? "new"} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <div className="field"><label htmlFor="label">Nom</label><input id="label" name="label" required defaultValue={editing?.label ?? ""} placeholder="SAP FI CO" /></div>
          <div className="field"><label htmlFor="keywords">Mots-clés</label><input id="keywords" name="keywords" required defaultValue={editing?.keywords ?? ""} placeholder="SAP FI CO" /></div>
          <div className="field"><label htmlFor="location">Lieu (vide : France entière)</label><input id="location" name="location" defaultValue={editing?.location ?? ""} placeholder="Lyon" /></div>
          <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", gap: 16, flexWrap: "wrap" }}>
            <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Contrats (aucun coché : tous)</legend>
            {CONTRACTS.map((c) => (
              <label key={c} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}>
                <input type="checkbox" name="contractTypes" value={c} defaultChecked={editing?.contractTypes.includes(c)} /> {c}
              </label>
            ))}
          </fieldset>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}>
            <input type="checkbox" name="active" defaultChecked={editing?.active ?? true} /> Active
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <SubmitButton className="btn" pendingLabel="Enregistrement…">{editing ? "Enregistrer" : "Ajouter la requête"}</SubmitButton>
            {editing && <Link className="btn btn--secondary" href="/signals/queries">Annuler</Link>}
          </div>
        </form>
      </section>
    </>
  );
}
