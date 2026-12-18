import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { SubmitButton } from "@/components/SubmitButton";
import { COMPONENTS, type Weights } from "@/lib/radar/heat";
import { MIN_SAMPLE, refitSamples } from "@/lib/radar/refit";
import { applyWeightsAction, rejectWeightsAction } from "../actions";

export const dynamic = "force-dynamic";

const LABELS: Record<string, string> = { need: "Besoin", timing: "Calendrier", fit: "Adéquation", access: "Accès", momentum: "Dynamique" };
const STATUS: Record<string, string> = { ACTIVE: "En vigueur", PROPOSED: "Proposée", REJECTED: "Rejetée", RETIRED: "Ancienne" };

export default async function WeightsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const [versions, samples] = await Promise.all([prisma.radarWeights.findMany({ orderBy: { version: "desc" } }), refitSamples()]);
  const active = versions.find((v) => v.status === "ACTIVE");
  const aw = (active?.weights ?? {}) as Weights;
  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/radar">Radar SAP</Link> / Poids de la chaleur</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Poids de la chaleur</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            Chaque mois, une régression logistique sur les dossiers convertis ou écartés propose de nouveaux poids. Rien ne change sans toi.
            {" "}{samples.length} compte{samples.length > 1 ? "s" : ""} étiqueté{samples.length > 1 ? "s" : ""}{samples.length < MIN_SAMPLE ? ` : il en faut ${MIN_SAMPLE} pour une proposition (pas assez de recul).` : "."}
          </p>
        </div>
        <Link className="btn btn--secondary" href="/admin/jobs?job=radar_refit#radar_refit">Journal</Link>
      </header>
      {sp.error && <div className="banner banner--danger" role="alert"><span>{sp.error}</span></div>}
      {sp.applied && <div className="banner banner--success" role="status"><span>Nouveaux poids appliqués : {sp.applied} compte{Number(sp.applied) > 1 ? "s" : ""} recalculé{Number(sp.applied) > 1 ? "s" : ""}.</span></div>}
      {sp.rejected && <div className="banner banner--success" role="status"><span>Proposition rejetée.</span></div>}
      <section className="card card--flush" aria-label="Versions">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Version</th>{COMPONENTS.map((k) => <th key={k} className="r">{LABELS[k]}</th>)}<th>Échantillon</th><th /></tr></thead>
            <tbody>
              {versions.map((v) => {
                const w = v.weights as Weights;
                return (
                  <tr key={v.id}>
                    <td><strong>v{v.version}</strong> <span className={`chip ${v.status === "ACTIVE" ? "chip--success" : v.status === "PROPOSED" ? "chip--accent" : ""}`}>{STATUS[v.status]}</span>{v.notes && <div className="muted small">{v.notes}</div>}</td>
                    {COMPONENTS.map((k) => <td key={k} className="r num">{w[k]}{v.status === "PROPOSED" && active && w[k] !== aw[k] && <div className="muted small">{w[k] > aw[k] ? "+" : ""}{w[k] - aw[k]}</div>}</td>)}
                    <td className="small">{v.sampleSize ?? "—"}</td>
                    <td>
                      {v.status === "PROPOSED" && (
                        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                          <form action={rejectWeightsAction}><input type="hidden" name="id" value={v.id} /><SubmitButton className="btn btn--secondary btn--sm" pendingLabel="…">Rejeter</SubmitButton></form>
                          <form action={applyWeightsAction}><input type="hidden" name="id" value={v.id} /><SubmitButton className="btn btn--sm" pendingLabel="Recalcul…">Appliquer</SubmitButton></form>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
