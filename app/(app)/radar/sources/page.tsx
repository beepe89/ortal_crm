import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { SubmitButton } from "@/components/SubmitButton";
import { SOURCE_LABELS } from "@/lib/radar/labels";
import { radarDemo } from "@/lib/radar/collect";
import { addDocumentAction, deleteSourceAction, saveSourceAction, testSourceAction } from "../actions";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null) => (d ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : "jamais");

export default async function RadarSourcesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const [sources, accounts, counts] = await Promise.all([
    prisma.radarSource.findMany({ orderBy: [{ kind: "asc" }, { label: "asc" }] }),
    prisma.account.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.evidence.groupBy({ by: ["source"], _count: true }),
  ]);
  const count = (k: string) => counts.find((c) => c.source === k)?._count ?? 0;

  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/radar">Radar SAP</Link> / Sources</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Sources du radar</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            Chaque matin à 5 h 30, chaque source active est lue, chaque élément est rattaché à un compte et l&apos;IA en tire des faits, chacun avec sa citation.
            {radarDemo() && " Mode démonstration : les sources lisent des réponses enregistrées."}
          </p>
        </div>
        <div className="row">
          <Link className="btn btn--secondary" href="/radar/resolve">Entreprises à rattacher</Link>
          <Link className="btn btn--secondary" href="/admin/jobs?job=radar_collect#radar_collect">Journal des exécutions</Link>
        </div>
      </header>
      {sp.error && <div className="banner banner--danger" role="alert"><span>{sp.error}</span></div>}
      {sp.saved && <div className="banner banner--success" role="status"><span>Source enregistrée.</span></div>}
      {sp.added && <div className="banner banner--success" role="status"><span>Document ajouté au radar : {sp.added} fait{Number(sp.added) > 1 ? "s" : ""} trouvé{Number(sp.added) > 1 ? "s" : ""}.</span></div>}

      <section className="card card--flush" aria-label="Sources">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Source</th><th>Réglages</th><th>Dernière lecture</th><th className="r">Éléments</th><th style={{ width: 230 }} /></tr></thead>
            <tbody>
              {sources.map((src) => {
                const cfg = src.config as { terms?: string[]; url?: string; fetchArticle?: boolean };
                return (
                  <tr key={src.id} id={`src-${src.id}`}>
                    <td>
                      <strong>{src.label}</strong>
                      <div className="muted small">{SOURCE_LABELS[src.kind]}{!src.active && " · désactivée"}</div>
                    </td>
                    <td>
                      <form action={saveSourceAction} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <input type="hidden" name="id" value={src.id} />
                        <input type="hidden" name="kind" value={src.kind} />
                        <input type="hidden" name="label" value={src.label} />
                        {src.kind === "PRESS" && (cfg as { gdelt?: boolean }).gdelt ? (
                          <>
                            <input type="hidden" name="gdelt" value="1" />
                            <input name="query" defaultValue={(cfg as { query?: string }).query ?? ""} aria-label={`Requête de ${src.label}`} style={{ minWidth: 260 }} />
                          </>
                        ) : src.kind === "PRESS" ? (
                          <>
                            <input name="url" defaultValue={cfg.url ?? ""} aria-label={`Flux de ${src.label}`} style={{ minWidth: 260 }} />
                            <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" name="fetchArticle" defaultChecked={!!cfg.fetchArticle} /> lire l&apos;article</label>
                          </>
                        ) : src.kind === "JOB_POSTING" || src.kind === "BODACC" ? (
                          <span className="muted small">{src.kind === "BODACC" ? "Interrogé seulement pour les entreprises du radar" : "Offres lues par la veille"}</span>
                        ) : (
                          <input name="terms" defaultValue={(cfg.terms ?? []).join(", ")} aria-label={`Termes de ${src.label}`} style={{ minWidth: 260 }} />
                        )}
                        <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" name="active" defaultChecked={src.active} /> active</label>
                        <SubmitButton className="btn btn--secondary btn--sm" pendingLabel="…">Enregistrer</SubmitButton>
                      </form>
                    </td>
                    <td className="small">
                      {fmt(src.lastRunAt)}{src.lastCount !== null && ` · ${src.lastCount} nouveau${(src.lastCount ?? 0) > 1 ? "x" : ""}`}
                      {src.lastError && <div style={{ color: "var(--danger, #B42318)" }}>{src.lastError}</div>}
                      {sp.tested === src.id && (
                        <div className="banner banner--violet" style={{ marginTop: 6 }}>
                          <span>{sp.testError ? `Échec : ${sp.testError}` : `Test sur 7 jours : ${sp.count} élément${Number(sp.count) > 1 ? "s" : ""} (rien n'est enregistré).${sp.sample ? ` ${sp.sample}` : ""}`}</span>
                        </div>
                      )}
                    </td>
                    <td className="r num">{src.kind === "PRESS" ? "" : count(src.kind)}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                        <form action={testSourceAction}><input type="hidden" name="id" value={src.id} /><SubmitButton className="btn btn--secondary btn--sm" pendingLabel="Test…">Tester</SubmitButton></form>
                        {src.kind === "PRESS" && <form action={deleteSourceAction}><input type="hidden" name="id" value={src.id} /><SubmitButton className="btn btn--danger-ghost btn--sm" pendingLabel="…">Retirer</SubmitButton></form>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20 }}>
        <section className="card" aria-label="Ajouter un flux de presse">
          <h2>Ajouter un flux de presse</h2>
          <form action={saveSourceAction} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <input type="hidden" name="kind" value="PRESS" />
            <input type="hidden" name="active" value="on" />
            <div><label htmlFor="new-label">Nom</label><input id="new-label" name="label" required placeholder="ex. LeMagIT" /></div>
            <div><label htmlFor="new-url">Adresse du flux RSS</label><input id="new-url" name="url" required placeholder="https://…/feed" /></div>
            <label className="small" style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" name="fetchArticle" /> Lire la page de l&apos;article (seulement si l&apos;éditeur l&apos;autorise ; robots.txt est toujours respecté)</label>
            <SubmitButton pendingLabel="…">Ajouter</SubmitButton>
          </form>
        </section>
        <section className="card" aria-label="Ajouter un document">
          <h2>Ajouter un document</h2>
          <p className="muted small" style={{ margin: 0 }}>Rapport annuel, article, PDF : lu comme les autres sources. Les faits ne sont gardés qu&apos;avec leur citation.</p>
          <form action={addDocumentAction} encType="multipart/form-data" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div><label htmlFor="doc-file">Fichier (PDF ou .docx)</label><input id="doc-file" name="file" type="file" accept=".pdf,.docx" /></div>
            <div><label htmlFor="doc-url">ou adresse d&apos;une page publique</label><input id="doc-url" name="url" placeholder="https://…" /></div>
            <div>
              <label htmlFor="doc-account">Compte concerné (facultatif)</label>
              <select id="doc-account" name="accountId" defaultValue="">
                <option value="">L&apos;IA identifie l&apos;entreprise</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <SubmitButton pendingLabel="Lecture…">Ajouter au radar</SubmitButton>
          </form>
        </section>
      </div>
    </>
  );
}
