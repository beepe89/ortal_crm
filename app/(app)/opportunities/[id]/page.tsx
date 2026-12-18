import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { matchProfilesForOpportunity } from "@/lib/matching";
import { ACCOUNT_STATUS_LABELS, STAGES, STAGE_LABELS, isIn } from "@/lib/crm";
import { AUDIT_LABELS, FIELD_LABELS } from "@/lib/audit";
import { ContactLinks } from "../../contacts/ContactLinks";
import { updateStageAction } from "./actions";
import { skillLevelLabel } from "@/lib/skill-levels";

export const dynamic = "force-dynamic";


export default async function OpportunityDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const user = await requireStaff();
  const { id } = await params;
  const { error, saved } = await searchParams;

  const opportunity = await prisma.opportunity.findUnique({
    where: { id },
    include: {
      owner: true,
      account: true,
      contacts: { include: { contact: true }, orderBy: { contact: { lastName: "asc" } } },
      requiredSkills: { include: { skill: true } },
      missions: true,
      signals: { select: { id: true, score: true, companyName: true, _count: { select: { postings: true } } } },
    },
  });
  if (!opportunity) notFound();

  const [matches, history] = await Promise.all([
    matchProfilesForOpportunity(id),
    prisma.auditLog.findMany({
      where: { targetType: "Opportunity", targetId: id },
      include: { actor: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);
  const canEdit = ["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role);
  // noms des comptes/responsables cités dans l'historique
  const ids = history.flatMap((h) => {
    const d = (h.details ?? {}) as Record<string, { from?: string | null; to?: string | null }>;
    return [d.accountId?.from, d.accountId?.to, d.ownerId?.from, d.ownerId?.to].filter((v): v is string => !!v);
  });
  const [hAccounts, hUsers] = await Promise.all([
    prisma.account.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
  ]);
  const nameOf = new Map([...hAccounts, ...hUsers].map((x) => [x.id, x.name]));
  const show = (k: string, v: string | null | undefined): string => {
    if (v == null || v === "") return "—";
    if (k === "stage" && isIn(STAGES, v)) return STAGE_LABELS[v];
    if (k === "estimatedAmount") return `${Number(v).toLocaleString("fr-FR")} €`;
    if (k === "probability") return `${v} %`;
    if (k === "durationMonths") return `${v} mois`;
    if (k === "expectedStart") return new Date(`${v}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC" });
    return nameOf.get(v) ?? v;
  };
  const describe = (action: string, details: unknown) => {
    const d = (details ?? {}) as Record<string, { from?: string | null; to?: string | null } | string>;
    if (action === "opportunity.stage") {
      const x = d as unknown as { from: string; to: string };
      return `${show("stage", x.from)} → ${show("stage", x.to)}`;
    }
    if (action === "opportunity.update") {
      return Object.entries(d)
        .map(([k, v]) => (typeof v === "object" && v ? `${FIELD_LABELS[k] ?? k} : ${show(k, v.from)} → ${show(k, v.to)}` : k))
        .join(" · ");
    }
    return "";
  };

  const STEPS = ["LEAD", "QUALIFIED", "PROPOSAL", "NEGOTIATION", "WON"] as const;
  const idx = STEPS.indexOf(opportunity.stage as (typeof STEPS)[number]);
  const next = idx >= 0 && idx < STEPS.length - 1 ? STEPS[idx + 1] : null;
  const signal = opportunity.signals[0] ?? null;
  const mission = opportunity.missions[0] ?? null;
  const canPropose = ["ADMIN", "MANAGER"].includes(user.role);
  const proposeHref = (consultantId: string) => (mission ? `/missions/${mission.id}?consultant=${consultantId}#staffing` : `/missions/new?opportunityId=${opportunity.id}`);
  const short = (n: string) => n.replace(/^S\/4HANA |^SAP /, "").replace(/ \(.*\)$/, "");
  const fmtStart = opportunity.expectedStart ? opportunity.expectedStart.toLocaleDateString("fr-FR", { timeZone: "UTC", month: "short", year: "numeric" }) : "—";

  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/opportunities">Opportunités</Link> / {opportunity.account.name}</nav>
      {error && <div className="banner banner--danger" role="alert"><span>{error}</span></div>}
      {saved && <div className="banner banner--success" role="status"><span>Opportunité enregistrée.</span></div>}
      <header className="page-head" style={{ alignItems: "flex-start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h1>{opportunity.title}</h1>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 13, color: "var(--muted)" }}>
            {signal && (
              <Link className="chip chip--ai" href={`/signals?id=${signal.id}`} title="Voir le signal d'origine">
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--cyan-glow)" strokeWidth="2"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>
                Créée depuis un signal IA · score {signal.score}
              </Link>
            )}
            <span>
              <Link href={`/accounts/${opportunity.account.id}`}>{opportunity.account.name}</Link> · {ACCOUNT_STATUS_LABELS[opportunity.account.status].toLowerCase()} · suivie par {opportunity.owner.name}
            </span>
            {opportunity.stage === "LOST" && <span className="chip chip--danger">Perdue</span>}
          </div>
        </div>
        {canEdit && (
          <div style={{ display: "flex", gap: 8 }}>
            <Link className="btn btn--secondary" href={`/opportunities/${opportunity.id}/edit`}>Modifier</Link>
            {next && (
              <form action={updateStageAction}>
                <input type="hidden" name="opportunityId" value={opportunity.id} />
                <input type="hidden" name="stage" value={next} />
                <button className="btn" type="submit">Passer en {STAGE_LABELS[next].toLowerCase()} →</button>
              </form>
            )}
          </div>
        )}
      </header>

      <div className="stepper" aria-label="Étapes">
        {STEPS.map((st, i) => (
          <div key={st} className={`step ${opportunity.stage === st ? "step--current" : idx > i ? "step--done" : ""}`} aria-current={opportunity.stage === st ? "step" : undefined}>
            <span className="step-num">{idx > i ? "✓" : i + 1}</span>{STAGE_LABELS[st]}
          </div>
        ))}
      </div>
      {canEdit && (
        <form action={updateStageAction} className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: -8 }}>
          <input type="hidden" name="opportunityId" value={opportunity.id} />
          <select key={opportunity.stage} name="stage" aria-label="Étape" defaultValue={opportunity.stage} style={{ width: "auto" }}>
            {STAGES.map((st) => <option key={st} value={st}>{STAGE_LABELS[st]}</option>)}
          </select>
          <button className="btn btn--secondary btn--sm" type="submit">Changer l&apos;étape</button>
        </form>
      )}

      <section className="kpi-grid" aria-label="Chiffres clés">
        <div className="card kpi"><span className="kpi-label">Montant estimé</span><span className="kpi-value">{opportunity.estimatedAmount ? `${Number(opportunity.estimatedAmount).toLocaleString("fr-FR")} €` : "—"}</span></div>
        <div className="card kpi"><span className="kpi-label">Probabilité</span><span className="kpi-value">{opportunity.probability != null ? `${opportunity.probability} %` : "—"}</span></div>
        <div className="card kpi"><span className="kpi-label">Démarrage</span><span className="kpi-value">{fmtStart.charAt(0).toUpperCase() + fmtStart.slice(1)}</span></div>
        <div className="card kpi"><span className="kpi-label">Durée</span><span className="kpi-value">{opportunity.durationMonths ? `${opportunity.durationMonths} mois` : "—"}</span></div>
      </section>

      <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="card card--flush" aria-label="Pré-matching des profils">
            <div className="card-head"><h2>Pré-matching des profils</h2><span className="muted small">Compétences et disponibilité au démarrage</span></div>
            {matches.length === 0 ? (
              <p className="muted" style={{ padding: "0 20px 16px", margin: 0 }}>Renseigne des compétences requises pour voir les profils pré-matching.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Profil</th><th>Score</th><th>Compétences</th><th>Disponibilité</th><th /></tr></thead>
                  <tbody>
                    {matches.map((m) => (
                      <tr key={m.consultantId}>
                        <th scope="row">
                          <Link href={`/profiles/${m.consultantId}`} style={{ fontWeight: 600, color: "var(--ink)" }}>{m.name}</Link>
                          <div className="muted small" style={{ fontWeight: 400 }}>{[m.title, m.location].filter(Boolean).join(" · ")}</div>
                        </th>
                        <td className="num" style={{ whiteSpace: "nowrap" }}><span className="score-bar-h"><span style={{ width: `${m.score}%` }} /></span><strong>{m.score}</strong></td>
                        <td className="small">
                          {m.matchedSkills.map((x) => `${short(x.skill)} ${skillLevelLabel(x.actual)}`).join(" · ") || <span className="muted">—</span>}
                          {m.missingSkills.length > 0 && <div style={{ color: "var(--danger-ink)" }}>Manque : {m.missingSkills.map((x) => short(x.skill)).join(", ")}</div>}
                        </td>
                        <td><Availability m={m} start={opportunity.expectedStart} /></td>
                        <td style={{ textAlign: "right" }}>{canPropose && m.score > 0 && <Link href={proposeHref(m.consultantId)} style={{ fontWeight: 600, fontSize: 13 }}>Proposer</Link>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <ContactLinks
            kind="opportunity"
            entityId={opportunity.id}
            account={opportunity.account}
            links={opportunity.contacts}
            canEdit={["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role)}
          />

          {opportunity.description && (
            <section className="card" aria-label="Description">
              <h2>Description</h2>
              <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 14 }}>{opportunity.description}</p>
              {opportunity.source && <span className="muted small">Source : {opportunity.source}</span>}
            </section>
          )}
        </div>

        <aside style={{ flex: "1 1 280px", maxWidth: 380, display: "flex", flexDirection: "column", gap: 20 }}>
          <section className="card" aria-label="Compétences requises">
            <h2>Besoins</h2>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {opportunity.requiredSkills.map((r) => (
                <span key={r.skillId} className="chip chip--accent" title={`${r.skill.name} · ${r.skill.category}`}>{short(r.skill.name)} · {skillLevelLabel(r.levelRequired)} · ×{r.headcount}</span>
              ))}
              {opportunity.requiredSkills.length === 0 && <span className="muted small">Aucune compétence requise renseignée.</span>}
            </div>
            {signal && <span className="muted small">Pré-remplis depuis {signal._count.postings} offre{signal._count.postings > 1 ? "s" : ""} d&apos;emploi · modifiables</span>}
          </section>

          <section className="card" aria-label="Missions liées">
            <h2>Missions liées</h2>
            {opportunity.missions.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>Aucune mission liée.</p>
            ) : (
              opportunity.missions.map((m) => <Link key={m.id} href={`/missions/${m.id}`} style={{ fontSize: 14 }}>{m.title}</Link>)
            )}
          </section>

          <section className="card" aria-label="Historique">
            <h2>Historique</h2>
            {history.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>Aucune modification enregistrée.</p>
            ) : (
              history.map((h) => (
                <div key={h.id} style={{ display: "flex", gap: 12, fontSize: 13 }}>
                  <span className="muted num" style={{ flex: "0 0 52px" }}>{h.createdAt.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" })}</span>
                  <span>
                    {AUDIT_LABELS[h.action] ?? h.action}
                    {describe(h.action, h.details) && <span className="muted"> · {describe(h.action, h.details)}</span>}
                    <span className="muted"> · {h.actor?.name ?? "Système"}</span>
                  </span>
                </div>
              ))
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

const shortDay = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" }).replace(/^1 /, "1er ");

/** Availability chip of the pre-matching (F5): free at start, partly free, free from a date, or staffed. */
function Availability({ m, start }: { m: { freeAtStart: number; availableFrom: Date | null; busyUntil: Date | null }; start: Date | null }) {
  const ref = start && start > new Date() ? start : new Date();
  if (m.freeAtStart >= 100 && m.availableFrom && m.availableFrom <= ref) return <span className="chip chip--success">{start && start > new Date() ? "Libre au démarrage" : "Maintenant"}</span>;
  if (m.availableFrom && m.availableFrom > ref) return <span className="chip chip--success">{shortDay(m.availableFrom)}</span>;
  if (m.freeAtStart >= 50) return <span className="chip chip--warning">{m.freeAtStart} % libre</span>;
  return <span className="chip">{m.busyUntil ? `Staffé → ${shortDay(m.busyUntil)}` : "Staffé"}</span>;
}
