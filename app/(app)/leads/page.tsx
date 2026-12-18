import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

const FILE_STATUS: Record<string, { label: string; chip: string }> = {
  DRAFT: { label: "Brouillon", chip: "chip--outline" }, REVIEWED: { label: "Relu", chip: "chip--accent" }, CONVERTED: { label: "Converti", chip: "chip--success" }, DISCARDED: { label: "Écarté", chip: "" },
};
const RUN: Record<string, string> = { RUNNING: "en préparation", DONE: "", INCOMPLETE: "incomplet", FAILED: "échec" };
const dt = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short", year: "numeric" });

export default async function LeadsPage() {
  await requireRole("ADMIN", "COMMERCIAL");
  const files = await prisma.leadFile.findMany({
    include: { account: { select: { name: true, heat: true } }, run: { select: { status: true, costEur: true, trigger: true } }, createdBy: { select: { name: true } } },
    orderBy: { createdAt: "desc" }, take: 200,
  });
  const month = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const cost = files.filter((f) => f.createdAt >= month).reduce((t, f) => t + (f.run?.costEur ?? 0), 0);
  return (
    <>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Dossiers de prospection</h1>
          <p className="page-sub" style={{ margin: 0 }}>Préparés par l&apos;agent à partir du radar, relus section par section avant toute conversion. Coût estimé ce mois : {cost.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €.</p>
        </div>
        <Link className="btn btn--secondary" href="/radar">Radar</Link>
      </header>
      <section className="card card--flush" aria-label="Dossiers">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Compte</th><th>Statut</th><th className="r">Chaleur</th><th>Date</th><th>Demandé par</th><th className="r">Coût</th></tr></thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td><Link href={`/leads/${f.id}`}><strong>{f.account.name}</strong></Link></td>
                  <td><span className={`chip ${FILE_STATUS[f.status].chip}`}>{FILE_STATUS[f.status].label}</span>{f.run && RUN[f.run.status] && <span className="muted small"> · {RUN[f.run.status]}</span>}</td>
                  <td className="r num">{f.heatAtCreation ?? "—"}</td>
                  <td className="small">{dt(f.createdAt)}</td>
                  <td className="small">{f.run?.trigger === "auto" ? "automatique" : f.createdBy?.name ?? "—"}</td>
                  <td className="r num small">{(f.run?.costEur ?? 0).toLocaleString("fr-FR", { maximumFractionDigits: 3 })} €</td>
                </tr>
              ))}
              {files.length === 0 && <tr><td colSpan={6} className="muted">Aucun dossier. Depuis l&apos;onglet Radar d&apos;un compte : « Préparer le dossier ».</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
