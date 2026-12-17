import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { matchProfilesForOpportunity } from "@/lib/matching";
import { ACCOUNT_STATUS_LABELS, STAGES, STAGE_LABELS } from "@/lib/crm";
import { ContactLinks } from "../../contacts/ContactLinks";
import { updateStageAction } from "./actions";

export const dynamic = "force-dynamic";


export default async function OpportunityDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;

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

  const matches = await matchProfilesForOpportunity(id);

  return (
    <>
      {error && <div className="error-box" role="alert">{error}</div>}
      <div className="row space-between mb">
        <h1>{opportunity.title}</h1>
        <span className={`badge ${opportunity.stage}`}>{STAGE_LABELS[opportunity.stage]}</span>
      </div>
      {["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role) && (
        <form action={updateStageAction} className="row mb">
          <input type="hidden" name="opportunityId" value={opportunity.id} />
          <select key={opportunity.stage} name="stage" aria-label="Étape" defaultValue={opportunity.stage} style={{ width: "auto" }}>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
          </select>
          <button className="secondary" type="submit">Changer l&apos;étape</button>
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
          <p className="muted">Renseignez des compétences requises pour voir les profils pré-matching.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Consultant</th>
                <th>Poste / Seniority</th>
                <th>Score</th>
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
    </>
  );
}
