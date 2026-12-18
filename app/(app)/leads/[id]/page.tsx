import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SubmitButton } from "@/components/SubmitButton";
import { SECTIONS, SECTION_KEYS, type Sections } from "@/lib/agent/sections";
import { FACT_LABELS, SOURCE_LABELS, factLine } from "@/lib/radar/labels";
import { convertLeadAction, discardLeadAction, editSectionAction, validateSectionAction } from "../actions";

export const dynamic = "force-dynamic";

const TOOL_LABELS: Record<string, string> = {
  search_evidence: "Lit les éléments du radar", search_sources: "Cherche dans les sources", read_url: "Lit une page", company_register: "Consulte le registre",
  bench_match: "Cherche les consultants", crm_history: "Lit l'historique CRM", write_section: "Rédige une section",
};
const STATUS: Record<string, { label: string; chip: string }> = {
  RUNNING: { label: "En préparation", chip: "chip--violet" }, DONE: { label: "Terminé", chip: "chip--success" }, INCOMPLETE: { label: "Incomplet", chip: "chip--warning" }, FAILED: { label: "Échec", chip: "chip--danger" },
};
const FILE_STATUS: Record<string, string> = { DRAFT: "Brouillon", REVIEWED: "Relu", CONVERTED: "Converti", DISCARDED: "Écarté" };
const dt = (d: Date | null) => (d ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : "—");

/** Section text with its source markers turned into links and chips. */
function Rich({ text, order }: { text: string; order: Map<string, number> }) {
  const parts = text.split(/(\[(?:#[a-z0-9]+|crm|équipe|equipe|hypothèse|hypothese)\])/gi);
  return (
    <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.55 }}>
      {parts.map((p, i) => {
        const m = /^\[#([a-z0-9]+)\]$/i.exec(p);
        if (m) return <a key={i} href={`#ev-${m[1]}`} className="chip chip--accent" style={{ fontSize: 10, padding: "0 6px", margin: "0 2px" }} title="Voir la source">{order.get(m[1]) ?? "?"}</a>;
        if (/^\[(crm|équipe|equipe)\]$/i.test(p)) return <span key={i} className="chip" style={{ fontSize: 10, padding: "0 6px", margin: "0 2px" }}>{p.slice(1, -1).toUpperCase() === "CRM" ? "CRM" : "équipe"}</span>;
        if (/^\[hypoth/i.test(p)) return <span key={i} className="chip chip--warning" style={{ fontSize: 10, padding: "0 6px", margin: "0 2px" }}>hypothèse</span>;
        return <span key={i}>{p}</span>;
      })}
    </div>
  );
}

export default async function LeadFilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("ADMIN", "COMMERCIAL");
  const { id } = await params;
  const sp = await searchParams;
  const f = await prisma.leadFile.findUnique({
    where: { id },
    include: { account: { select: { id: true, name: true, heat: true } }, run: { include: { steps: { orderBy: { index: "asc" } } } }, opportunity: { select: { id: true, title: true } }, createdBy: { select: { name: true } } },
  });
  if (!f) notFound();
  const sections = (f.sections as Sections) ?? {};
  const running = f.run?.status === "RUNNING";
  const cited = [...new Set(Object.values(sections).flatMap((s) => s?.sources ?? []))];
  const evidences = await prisma.evidence.findMany({ where: { id: { in: cited } }, include: { facts: true }, orderBy: { publishedAt: "asc" } });
  const order = new Map(evidences.map((e, i) => [e.id, i + 1]));
  const allValid = SECTION_KEYS.every((k) => sections[k]?.validatedAt);
  const open = f.status === "DRAFT" || f.status === "REVIEWED";
  const st = f.run ? STATUS[f.run.status] : null;
  const last = f.run?.steps.at(-1);

  return (
    <>
      <AutoRefresh active={running} />
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/leads">Dossiers</Link> / {f.account.name}</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h1>Dossier de prospection — {f.account.name}</h1>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {st && <span className={`chip ${st.chip}`}>{st.label}</span>}
            <span className="chip chip--outline">{FILE_STATUS[f.status]}</span>
            <span className="muted small">Chaleur {f.heatAtCreation ?? "—"} · {f.run?.trigger === "auto" ? "préparé automatiquement" : `demandé par ${f.createdBy?.name ?? "—"}`} le {dt(f.createdAt)}</span>
          </div>
        </div>
        <div className="row">
          <Link className="btn btn--secondary" href={`/accounts/${f.account.id}?tab=radar`}>Radar du compte</Link>
          {f.opportunity && <Link className="btn" href={`/opportunities/${f.opportunity.id}`}>Voir l&apos;opportunité</Link>}
        </div>
      </header>
      {sp.error && <div className="banner banner--danger" role="alert"><span>{sp.error}</span></div>}
      {sp.warn && <div className="banner banner--warning" role="status"><span>Section enregistrée, à corriger avant validation : {sp.warn}</span></div>}
      {sp.discarded && <div className="banner banner--success" role="status"><span>Dossier écarté.</span></div>}
      {running && <div className="banner banner--violet" role="status"><span>L&apos;agent travaille{last ? ` : ${TOOL_LABELS[last.tool] ?? last.tool}${last.tool === "write_section" ? ` (${SECTIONS.find((s) => s.key === (last.input as { key?: string }).key)?.title ?? ""})` : ""}` : "…"} · {f.run!.steps.length} étape{f.run!.steps.length > 1 ? "s" : ""}. La page se met à jour seule.</span></div>}
      {f.run?.status === "INCOMPLETE" && <div className="banner banner--warning" role="status"><span>Dossier incomplet : {f.run.stopReason}. Les sections rédigées sont gardées.</span></div>}
      {f.run?.status === "FAILED" && <div className="banner banner--danger" role="alert"><span>L&apos;agent s&apos;est arrêté : {f.run.stopReason}</span></div>}
      {f.status === "DISCARDED" && <div className="banner banner--warning"><span>Écarté : {f.discardReason}</span></div>}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(260px, 1fr)", gap: 20, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {SECTIONS.map((def, i) => {
            const s = sections[def.key];
            return (
              <section key={def.key} id={`s-${def.key}`} className="card" aria-label={def.title} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0 }}>{i + 1}. {def.title}</h2>
                  {s?.validatedAt ? <span className="chip chip--success">Validée</span> : s ? <span className="chip chip--outline">À relire</span> : <span className="chip">{running ? "En attente" : "Absente"}</span>}
                </div>
                {s ? <Rich text={s.content} order={order} /> : <p className="muted small" style={{ margin: 0 }}>{def.help}</p>}
                {s && s.issues.length > 0 && <div className="banner banner--warning"><span>{s.issues.join(" ")}</span></div>}
                {s && open && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
                    <details className="popover">
                      <summary className="btn btn--secondary btn--sm">Modifier</summary>
                      <form action={editSectionAction} style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8, minWidth: 420 }}>
                        <input type="hidden" name="fileId" value={f.id} />
                        <input type="hidden" name="key" value={def.key} />
                        <textarea name="content" defaultValue={s.content} rows={10} aria-label={`Texte de ${def.title}`} />
                        <span className="muted small">Garde les sources : [#id] d&apos;un élément, [crm], [équipe] ou [hypothèse].</span>
                        <SubmitButton className="btn btn--sm" pendingLabel="…">Enregistrer</SubmitButton>
                      </form>
                    </details>
                    {!s.validatedAt && <form action={validateSectionAction}><input type="hidden" name="fileId" value={f.id} /><input type="hidden" name="key" value={def.key} /><SubmitButton className="btn btn--sm" pendingLabel="…">Valider la section</SubmitButton></form>}
                  </div>
                )}
              </section>
            );
          })}
          {open && !running && (
            <section className="card" aria-label="Décision" style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between" }}>
              <form action={convertLeadAction} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <input type="hidden" name="fileId" value={f.id} />
                <button type="submit" className="btn" disabled={!allValid}>Convertir en opportunité</button>
                {!allValid && <span className="muted small">Valide les {SECTION_KEYS.length} sections d&apos;abord ({SECTION_KEYS.filter((k) => sections[k]?.validatedAt).length}/{SECTION_KEYS.length}).</span>}
              </form>
              <form action={discardLeadAction} style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
                <input type="hidden" name="fileId" value={f.id} />
                <div><label htmlFor="reason">Écarter, motif</label><input id="reason" name="reason" required placeholder="ex. hors cible" /></div>
                <SubmitButton className="btn btn--danger-ghost" pendingLabel="…">Écarter</SubmitButton>
              </form>
            </section>
          )}
        </div>

        <aside style={{ display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 16 }}>
          <section className="card" aria-label="Sources du dossier" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={{ margin: 0 }}>Sources</h2>
            {evidences.length === 0 && <p className="muted small" style={{ margin: 0 }}>Aucune source citée pour l&apos;instant.</p>}
            {evidences.map((e) => (
              <div key={e.id} id={`ev-${e.id}`} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span className="small"><span className="chip chip--accent" style={{ fontSize: 10, padding: "0 6px" }}>{order.get(e.id)}</span> <span className="muted">{SOURCE_LABELS[e.source]} · {e.publishedAt.toISOString().slice(0, 10)}</span></span>
                {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer" className="small" style={{ fontWeight: 600 }}>{e.title}</a> : <strong className="small">{e.title}</strong>}
                {e.facts.slice(0, 3).map((x) => <span key={x.id} className="small"><span className="muted">{FACT_LABELS[x.type]} : {factLine(x.type, x.data as Record<string, unknown>)}</span> <span className="evidence">{x.quote}</span></span>)}
              </div>
            ))}
          </section>
          {f.run && (
            <details className="card">
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>Comment l&apos;agent a travaillé ({f.run.steps.length} étapes)</summary>
              <ol style={{ margin: "10px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
                {f.run.steps.map((s) => (
                  <li key={s.id} className="small">
                    {TOOL_LABELS[s.tool] ?? s.tool}{s.tool === "write_section" ? ` : ${SECTIONS.find((x) => x.key === (s.input as { key?: string }).key)?.title ?? ""}` : ""}
                    {s.isError && <span style={{ color: "var(--danger, #B42318)" }}> — {String((s.output as { error?: string }).error ?? "erreur").slice(0, 140)}</span>}
                    <span className="muted"> · {s.durationMs} ms</span>
                  </li>
                ))}
              </ol>
              <p className="muted small" style={{ margin: "10px 0 0" }}>
                Modèle {f.run.model === "fake-agent" ? "démonstration" : f.run.model} · {f.run.tokensIn.toLocaleString("fr-FR")} jetons en entrée, {f.run.tokensOut.toLocaleString("fr-FR")} en sortie · coût estimé {f.run.costEur.toLocaleString("fr-FR", { maximumFractionDigits: 3 })} €
              </p>
            </details>
          )}
        </aside>
      </div>
    </>
  );
}
