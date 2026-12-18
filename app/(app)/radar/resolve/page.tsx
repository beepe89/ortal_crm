import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { SubmitButton } from "@/components/SubmitButton";
import { companyKey, displayName } from "@/lib/market/normalize";
import { FACT_LABELS, SOURCE_LABELS, factLine } from "@/lib/radar/labels";
import { confirmResolutionAction, ignoreResolutionAction } from "../actions";

export const dynamic = "force-dynamic";

const day = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const CONF: Record<string, string> = { high: "confiance élevée", medium: "confiance moyenne", low: "confiance faible" };

export default async function RadarResolvePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireRole("ADMIN", "COMMERCIAL");
  const sp = await searchParams;
  const [pending, accounts, resolved] = await Promise.all([
    prisma.evidence.findMany({ where: { resolution: "PENDING" }, include: { facts: true }, orderBy: { publishedAt: "desc" }, take: 300 }),
    prisma.account.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.evidence.count({ where: { resolution: "RESOLVED" } }),
  ]);
  // one card per company: SIREN (given or candidate), else normalised name
  const groups = new Map<string, typeof pending>();
  for (const e of pending) {
    const k = e.siren ?? e.candidateSiren ?? (e.companyName ? `n:${companyKey(e.companyName)}` : `e:${e.id}`);
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const list = [...groups.values()].sort((a, b) => b.reduce((t, e) => t + e.facts.length, 0) - a.reduce((t, e) => t + e.facts.length, 0));

  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/radar">Radar SAP</Link> / Entreprises à rattacher</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Entreprises à rattacher</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            {groups.size} entreprise{groups.size > 1 ? "s" : ""} en attente · {resolved} élément{resolved > 1 ? "s" : ""} déjà rattaché{resolved > 1 ? "s" : ""} à un compte.
            Aucun compte n&apos;est créé sans ta confirmation.
          </p>
        </div>
        {user.role === "ADMIN" && <Link className="btn btn--secondary" href="/radar/sources">Sources du radar</Link>}
      </header>
      {sp.error && <div className="banner banner--danger" role="alert"><span>{sp.error}</span></div>}
      {sp.linked && <div className="banner banner--success" role="status"><span>Rattaché : {sp.linked} élément{Number(sp.linked) > 1 ? "s" : ""} relié{Number(sp.linked) > 1 ? "s" : ""} au compte.</span></div>}
      {sp.ignored && <div className="banner banner--success" role="status"><span>Entreprise ignorée.</span></div>}
      {list.length === 0 && <div className="card"><p className="muted" style={{ margin: 0 }}>Rien à rattacher.</p></div>}

      {list.map((items) => {
        const e = items[0];
        const name = e.candidateName || e.companyName ? displayName([e.companyName, e.candidateName].filter((x): x is string => !!x)) : "Entreprise non identifiée";
        const siren = e.siren ?? e.candidateSiren;
        const facts = items.flatMap((x) => x.facts);
        return (
          <section key={e.id} className="card" aria-label={name} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <h2 style={{ margin: 0 }}>{name}</h2>
                <span className="muted small">
                  {e.companyName && e.candidateName && companyKey(e.companyName) !== companyKey(e.candidateName) ? `Écrit « ${e.companyName} » · ` : ""}
                  {siren ? `SIREN ${siren.replace(/(\d{3})(?=\d)/g, "$1 ")}` : "SIREN inconnu"}
                  {e.candidateConfidence && ` · ${CONF[e.candidateConfidence] ?? e.candidateConfidence}`}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
                {(e.candidateName || e.companyName) && (
                  <form action={confirmResolutionAction}>
                    <input type="hidden" name="evidenceId" value={e.id} />
                    <SubmitButton className="btn btn--sm" pendingLabel="…">Créer le compte « {name} »</SubmitButton>
                  </form>
                )}
                <form action={confirmResolutionAction} style={{ display: "flex", gap: 6 }}>
                  <input type="hidden" name="evidenceId" value={e.id} />
                  <select name="accountId" required defaultValue="" aria-label={`Compte existant pour ${name}`} style={{ maxWidth: 200 }}>
                    <option value="" disabled>Compte existant…</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <SubmitButton className="btn btn--secondary btn--sm" pendingLabel="…">Rattacher</SubmitButton>
                </form>
                <form action={ignoreResolutionAction}><input type="hidden" name="evidenceId" value={e.id} /><SubmitButton className="btn btn--danger-ghost btn--sm" pendingLabel="…">Ignorer</SubmitButton></form>
              </div>
            </div>
            {facts.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {facts.slice(0, 8).map((f) => <span key={f.id} className="chip" title={f.quote}>{FACT_LABELS[f.type]} : {factLine(f.type, f.data as Record<string, unknown>)}</span>)}
              </div>
            )}
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
              {items.map((x) => (
                <li key={x.id} className="small">
                  <span className="chip" style={{ fontSize: 11, padding: "1px 7px" }}>{SOURCE_LABELS[x.source]}</span>{" "}
                  {x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}</a> : x.title} <span className="muted">· {day(x.publishedAt)}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
