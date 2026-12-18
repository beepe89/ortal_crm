import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { Sparkline } from "@/components/Sparkline";
import { PHASE_LABELS } from "@/lib/radar/labels";
import { loadRadarList, type RadarFilters } from "@/lib/radar/view";
import { openSignalCount } from "@/lib/market/view";
import { SubmitButton } from "@/components/SubmitButton";
import { decodeQuery, encodeQuery, queryChips, runRadarQuery } from "@/lib/radar/ask";
import { loadRadarMetrics } from "@/lib/radar/metrics";
import { SOURCE_LABELS } from "@/lib/radar/labels";
import { EXAMPLE_QUESTIONS } from "@/lib/llm/prompts/radar-ask";
import { askRadarAction } from "./actions";

export const dynamic = "force-dynamic";

const day = (d: Date | null) => (d ? d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "—");
const heatClass = (h: number) => (h >= 75 ? "heat heat--hot" : h >= 50 ? "heat heat--warm" : "heat");
const SIZES = ["PME", "ETI", "GE"];
const PHASES = ["STUDY", "TENDER", "SELECTION", "BUILD", "ROLLOUT", "HYPERCARE", "RUN"];

export default async function RadarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const sp = await searchParams;
  const f: RadarFilters = { region: sp.region || undefined, sector: sp.sector || undefined, size: sp.size || undefined, product: sp.product || undefined, phase: sp.phase || undefined, status: sp.status || undefined, watched: sp.watched === "1" };
  const now = new Date();
  const asked = decodeQuery(sp.f);
  const [{ list, total, options }, pending, signals, metrics, answers] = await Promise.all([
    loadRadarList(f, user.id),
    prisma.evidence.count({ where: { resolution: "PENDING" } }),
    openSignalCount(),
    loadRadarMetrics(now),
    asked ? runRadarQuery(asked, user.id, now) : Promise.resolve(null),
  ]);
  const active = Object.values(f).some(Boolean);

  return (
    <>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Radar SAP</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            {total} compte{total > 1 ? "s" : ""} avec au moins un fait SAP, classés par chaleur. Chaque ligne du portrait renvoie à sa source.
          </p>
        </div>
        <div className="row">
          <Link className="btn btn--secondary" href="/radar/renewals">Renouvellements</Link>
          <Link className="btn btn--secondary" href="/radar/resolve">À rattacher{pending ? ` (${pending})` : ""}</Link>
          <Link className="btn btn--secondary" href="/signals">Offres d&apos;emploi{signals ? ` (${signals})` : ""}</Link>
          {user.role === "ADMIN" && <Link className="btn btn--secondary" href="/radar/sources">Sources</Link>}
        </div>
      </header>

      <section className="card radar-metrics" aria-label="Indicateurs du radar">
        <div><div className="muted small">Comptes avec un fait SAP</div><strong className="num" style={{ fontSize: 22 }}>{metrics.accounts}</strong></div>
        <div><div className="muted small">Nouveaux éléments cette semaine</div><strong className="num" style={{ fontSize: 22 }}>{metrics.newThisWeek.reduce((t, x) => t + x.count, 0)}</strong>{metrics.newThisWeek.length > 0 && <div className="muted small">{metrics.newThisWeek.map((x) => `${SOURCE_LABELS[x.source]} ${x.count}`).join(" · ")}</div>}</div>
        <div><div className="muted small">Dossiers préparés / convertis</div><strong className="num" style={{ fontSize: 22 }}>{metrics.files} / {metrics.converted}</strong>{metrics.conversion.length > 0 && <div className="muted small">Conversion par première source : {metrics.conversion.map((c) => `${SOURCE_LABELS[c.source]} ${c.rate} % (${c.converted}/${c.total})`).join(" · ")}</div>}</div>
        <div><div className="muted small">Coût IA ce mois</div><strong className="num" style={{ fontSize: 22 }}>{metrics.cost.pricesSet || metrics.cost.agent ? `${metrics.cost.total.toLocaleString("fr-FR")} €` : "—"}</strong><div className="muted small">{metrics.cost.pricesSet ? `agent ${metrics.cost.agent.toLocaleString("fr-FR")} €, lecture des sources ${metrics.cost.sources.toLocaleString("fr-FR")} €` : "prix non configurés (LLM_PRICE_*)"}</div></div>
        {user.role === "ADMIN" && <Link href="/radar/weights" className="small" style={{ marginLeft: "auto", alignSelf: "flex-end" }}>Poids de la chaleur</Link>}
      </section>

      <section className="card" aria-label="Interroger le radar" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <form action={askRadarAction} style={{ display: "flex", gap: 8 }}>
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Interroger le radar, par ex. « quels contrats publics SAP finissent en 2027 ? »" aria-label="Question" style={{ flex: 1 }} maxLength={500} />
          <SubmitButton pendingLabel="…">Interroger</SubmitButton>
        </form>
        {!asked && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} aria-label="Exemples de questions">
            {EXAMPLE_QUESTIONS.slice(0, 6).map((q) => (
              <form key={q} action={askRadarAction}><input type="hidden" name="q" value={q} /><button type="submit" className="chip chip--outline" style={{ cursor: "pointer", border: 0 }}>{q}</button></form>
            ))}
          </div>
        )}
        {asked && (asked.refused ? (
          <div className="banner banner--warning" role="status"><span>{asked.refusal}</span></div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }} aria-label="Ce que j'ai compris">
              <span className="small" style={{ fontWeight: 600 }}>Ce que j&apos;ai compris :</span>
              {queryChips(asked).map((c) => (
                <Link key={c.label} className="chip chip--accent" href={`/radar?${new URLSearchParams({ q: sp.q ?? "", f: encodeQuery(c.without) })}`} title="Retirer ce filtre">{c.label} ×</Link>
              ))}
              {queryChips(asked).length === 0 && <span className="muted small">aucun filtre : tout le radar</span>}
              <Link href="/radar" className="small">Effacer</Link>
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }} aria-label="Réponse">
              {answers!.map((r) => <li key={r.id}><Link href={`/accounts/${r.id}?tab=radar`}><strong>{r.name}</strong></Link> <span className="muted small">· chaleur {r.heat}{r.reasons.length ? ` · ${r.reasons.join(" · ")}` : ""}</span></li>)}
              {answers!.length === 0 && <li className="muted">Aucun compte ne correspond.</li>}
            </ul>
          </>
        ))}
      </section>

      <form className="card radar-filters" method="get" aria-label="Filtres">
        <div><label htmlFor="f-region">Région</label><select id="f-region" name="region" defaultValue={f.region ?? ""}><option value="">Toutes</option>{options.regions.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div><label htmlFor="f-sector">Secteur</label><select id="f-sector" name="sector" defaultValue={f.sector ?? ""}><option value="">Tous</option>{options.sectors.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label htmlFor="f-size">Taille</label><select id="f-size" name="size" defaultValue={f.size ?? ""}><option value="">Toutes</option>{SIZES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label htmlFor="f-product">Produit</label><select id="f-product" name="product" defaultValue={f.product ?? ""}><option value="">Tous</option>{options.products.map((p) => <option key={p}>{p}</option>)}</select></div>
        <div><label htmlFor="f-phase">Phase</label><select id="f-phase" name="phase" defaultValue={f.phase ?? ""}><option value="">Toutes</option>{PHASES.map((p) => <option key={p} value={p}>{PHASE_LABELS[p]}</option>)}</select></div>
        <div><label htmlFor="f-status">Relation</label><select id="f-status" name="status" defaultValue={f.status ?? ""}><option value="">Toutes</option><option value="CLIENT">Clients</option><option value="PROSPECT">Prospects</option></select></div>
        <label className="small" style={{ display: "flex", gap: 6, alignItems: "center", alignSelf: "center" }}><input type="checkbox" name="watched" value="1" defaultChecked={f.watched} /> Suivis</label>
        <button type="submit" className="btn btn--secondary">Filtrer</button>
        {active && <Link href="/radar" className="small">Effacer</Link>}
      </form>

      <section className="card card--flush" aria-label="Comptes du radar">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Compte</th><th>Chaleur</th><th>Base installée</th><th>Projet</th><th>Dernier élément</th><th>Repères</th></tr></thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link href={`/accounts/${a.id}?tab=radar`}><strong>{a.name}</strong></Link>
                    <div className="muted small">{[a.sector, a.size, a.region].filter(Boolean).join(" · ") || "—"}</div>
                  </td>
                  <td><span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}><span className={heatClass(a.heat)}>{a.heat}</span><Sparkline values={a.history} /></span></td>
                  <td><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{a.products.slice(0, 4).map((p) => <span key={p.product} className={`chip ${p.status === "planned" ? "chip--outline" : ""}`} title={p.status === "planned" ? "prévu" : "en place"}>{p.product}{p.status === "planned" ? " (prévu)" : ""}</span>)}{!a.products.length && <span className="muted">—</span>}</div></td>
                  <td className="small">{a.project ? a.project.label : <span className="muted">—</span>}</td>
                  <td className="small">{day(a.lastEvidence)}</td>
                  <td><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    {a.flags.renewal && <span className="chip chip--warning">Renouvellement</span>}
                    {a.flags.subcontracting && <span className="chip chip--violet">Sous-traitance</span>}
                    {a.flags.client && <span className="chip chip--success">Client</span>}
                    {a.watched && <span className="chip chip--accent">Suivi</span>}
                  </div></td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={6} className="muted">{active ? "Aucun compte ne correspond à ces filtres." : "Aucun compte dans le radar pour l'instant : rattache les entreprises en attente."}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
