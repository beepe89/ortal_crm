import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { matchProfilesForOpportunity } from "@/lib/matching";
import { ACCOUNT_STATUS_LABELS, STAGES, STAGE_LABELS, isIn } from "@/lib/crm";
import { AUDIT_LABELS, FIELD_LABELS } from "@/lib/audit";
import { ContactLinks } from "../../contacts/ContactLinks";
import { updateStageAction } from "./actions";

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

  return (
    <>
      {error && <div className="error-box" role="alert">{error}</div>}
      {saved && <div className="notice-box" role="status">Opportunité enregistrée.</div>}
      <div className="row space-between mb">
        <h1>{opportunity.title}</h1>
        <span className={`badge ${opportunity.stage}`}>{STAGE_LABELS[opportunity.stage]}</span>
      </div>
      {canEdit && (
        <form action={updateStageAction} className="row mb">
          <input type="hidden" name="opportunityId" value={opportunity.id} />
          <select key={opportunity.stage} name="stage" aria-label="Étape" defaultValue={opportunity.stage} style={{ width: "auto" }}>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
          </select>
          <button className="secondary" type="submit">Changer l&apos;étape</button>
          <Link className="btn" href={`/opportunities/${opportunity.id}/edit`}>Modifier l&apos;opportunité</Link>
        </form>
      )}

      <div className="panel">
        <h2>Détails</h2>
        <div className="form-grid">
          <div>
            <span className="muted small">Compte</span><br />
            <Link href={`/accounts/${opportunity.account.id}`}>{opportunity.account.name}</Link>{" "}
            <span className={`badge ACC_${opportunity.account.status}`}>{ACCOUNT_STATUS_LABELS[opportunity.account.status]}</span>
          </div>
          <div><span className="muted small">Commercial</span><br />{opportunity.owner.name}</div>
          <div>
            <span className="muted small">Montant estimé</span><br />
            {opportunity.estimatedAmount ? `${Number(opportunity.estimatedAmount).toLocaleString("fr-FR")} €` : "—"}
          </div>
          <div><span className="muted small">Probabilité</span><br />{opportunity.probability != null ? `${opportunity.probability} %` : "—"}</div>
          <div>
            <span className="muted small">Début prévu</span><br />
            {opportunity.expectedStart ? new Date(opportunity.expectedStart).toLocaleDateString("fr-FR") : "—"}
          </div>
          <div><span className="muted small">Durée</span><br />{opportunity.durationMonths ? `${opportunity.durationMonths} mois` : "—"}</div>
          <div><span className="muted small">Source</span><br />{opportunity.source ?? "—"}</div>
          <div className="full"><span className="muted small">Description</span><br />{opportunity.description ?? "—"}</div>
        </div>
      </div>

      <ContactLinks
        kind="opportunity"
        entityId={opportunity.id}
        account={opportunity.account}
        links={opportunity.contacts}
        canEdit={["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role)}
      />

      <div className="panel">
        <h2>Compétences requises</h2>
        {opportunity.requiredSkills.length === 0 ? (
          <p className="muted">Aucune compétence requise renseignée.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Compétence</th><th>Catégorie</th><th>Niveau requis</th><th>Effectif</th></tr>
            </thead>
            <tbody>
              {opportunity.requiredSkills.map((r) => (
                <tr key={r.skillId}>
                  <td>{r.skill.name}</td>
                  <td>{r.skill.category}</td>
                  <td>{r.levelRequired} / 5</td>
                  <td>{r.headcount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Pré-matching : profils correspondants</h2>
        {matches.length === 0 ? (
          <p className="muted">Renseigne des compétences requises pour voir les profils pré-matching.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Consultant</th>
                <th>Poste / Seniority</th>
                <th>Score</th>
                <th>Disponibilité</th>
                <th>Compétences couvertes</th>
                <th>Manquantes</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((m) => (
                <tr key={m.consultantId}>
                  <td>
                    <Link href={`/profiles/${m.consultantId}`}>{m.name}</Link>
                    {m.location && <div className="muted small">{m.location}</div>}
                  </td>
                  <td>{m.title}<br /><span className="muted small">{m.seniority}</span></td>
                  <td>
                    <div className="row">
                      <div className="score-bar"><div style={{ width: `${m.score}%` }} /></div>
                      <strong>{m.score} %</strong>
                    </div>
                  </td>
                  <td><Availability m={m} start={opportunity.expectedStart} /></td>
                  <td className="small">
                    {m.matchedSkills.map((s) => (
                      <div key={s.skill}>{s.skill} <span className="muted">(niv. {s.actual}/{s.required})</span></div>
                    ))}
                    {m.matchedSkills.length === 0 && <span className="muted">—</span>}
                  </td>
                  <td className="small">
                    {m.missingSkills.map((s) => (
                      <div key={s.skill} style={{ color: "var(--bad)" }}>{s.skill} (niv. {s.required} requis)</div>
                    ))}
                    {m.missingSkills.length === 0 && <span className="muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Missions liées</h2>
        {opportunity.missions.length === 0 ? (
          <p className="muted">Aucune mission liée.</p>
        ) : (
          <ul>
            {opportunity.missions.map((m) => (
              <li key={m.id}>
                <Link href={`/missions/${m.id}`}>{m.title}</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="panel">
        <h2>Historique</h2>
        {history.length === 0 ? (
          <p className="muted small">Aucune modification enregistrée.</p>
        ) : (
          <table>
            <thead><tr><th>Date</th><th>Action</th><th>Détail</th><th>Par</th></tr></thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="small">{h.createdAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" })}</td>
                  <td>{AUDIT_LABELS[h.action] ?? h.action}</td>
                  <td className="small">{describe(h.action, h.details)}</td>
                  <td className="small">{h.actor?.name ?? "Système"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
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
