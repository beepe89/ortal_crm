import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { incentivesEnabled } from "@/lib/features";
import { SPONSORSHIP_LABELS, SPONSORSHIP_TYPES, fmtDate } from "@/lib/crm";
import { addSponsorshipAction, closeSponsorshipAction, deleteSponsorshipAction } from "./actions";

export const dynamic = "force-dynamic";

function linkState(start: Date, end: Date | null, today: Date) {
  if (start > today) return "À venir";
  if (end && end < today) return "Clos";
  return "En cours";
}

export default async function ProfileDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;

  const consultant = await prisma.consultant.findUnique({
    where: { id },
    include: {
      user: true,
      skills: { include: { skill: true }, orderBy: [{ skill: { category: "asc" } }, { skill: { name: "asc" } }] },
      certifications: { orderBy: { obtainedAt: "desc" } },
      experiences: { orderBy: { startDate: "desc" } },
      staffings: {
        include: { mission: true },
        orderBy: { startDate: "desc" },
      },
      sponsoredBy: { include: { sponsor: { include: { user: { select: { name: true } } } } }, orderBy: { startDate: "desc" } },
      sponsorOf: { include: { consultant: { include: { user: { select: { name: true } } } } }, orderBy: { startDate: "desc" } },
    },
  });
  if (!consultant) notFound();

  // Incentives : visibles par les admins/managers et par la personne elle-même ; modifiables par les admins/managers.
  const canEditIncentives = incentivesEnabled() && ["ADMIN", "MANAGER"].includes(user.role);
  const canSeeIncentives = incentivesEnabled() && (canEditIncentives || consultant.userId === user.id);
  const sponsors = canEditIncentives
    ? await prisma.consultant.findMany({
        where: { active: true, id: { not: consultant.id } },
        include: { user: { select: { name: true } } },
        orderBy: { user: { name: "asc" } },
      })
    : [];
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayIso = today.toISOString().slice(0, 10);

  return (
    <>
      <h1>{consultant.user.name}</h1>
      {error && <div className="error-box" role="alert">{error}</div>}
      <div className="panel">
        <h2>Profil</h2>
        <div className="form-grid">
          <div><span className="muted small">Poste</span><br />{consultant.title}</div>
          <div><span className="muted small">Seniority</span><br />{consultant.seniority}</div>
          <div><span className="muted small">Email</span><br />{consultant.user.email}</div>
          <div><span className="muted small">Localisation</span><br />{consultant.location ?? "—"}</div>
          <div><span className="muted small">Téléphone</span><br />{consultant.phone ?? "—"}</div>
          <div>
            <span className="muted small">TJM</span><br />
            {consultant.dailyRate ? `${Number(consultant.dailyRate).toLocaleString("fr-FR")} €` : "—"}
          </div>
        </div>
      </div>

      {canSeeIncentives && (
        <div className="panel" id="incentives">
          <h2>Liens d&apos;incentive</h2>
          <p className="muted small">
            Référents intéressés à l&apos;activité de {consultant.user.name} (apporteur, mentor…). Un lien se clôt à une
            date ; il n&apos;est jamais réécrit, pour pouvoir recalculer une période passée.
          </p>
          <table>
            <thead>
              <tr><th>Type</th><th>Référent</th><th>Période</th><th>Part</th><th>État</th>{canEditIncentives && <th></th>}</tr>
            </thead>
            <tbody>
              {consultant.sponsoredBy.map((l) => {
                const state = linkState(l.startDate, l.endDate, today);
                return (
                  <tr key={l.id}>
                    <td>{SPONSORSHIP_LABELS[l.type]}</td>
                    <td>
                      <Link href={`/profiles/${l.sponsorId}`}>{l.sponsor.user.name}</Link>
                      {l.notes && <div className="muted small">{l.notes}</div>}
                    </td>
                    <td className="small">{fmtDate(l.startDate)} → {l.endDate ? fmtDate(l.endDate) : "…"}</td>
                    <td>{l.sharePercent != null ? `${Number(l.sharePercent)} %` : "—"}</td>
                    <td><span className={`badge ${state === "En cours" ? "ACC_CLIENT" : state === "À venir" ? "ACC_PROSPECT" : "ACC_INACTIVE"}`}>{state}</span></td>
                    {canEditIncentives && (
                      <td>
                        <div className="row">
                          {state !== "Clos" && (
                            <form action={closeSponsorshipAction} className="row">
                              <input type="hidden" name="sponsorshipId" value={l.id} />
                              <input type="date" name="endDate" aria-label="Date de fin" defaultValue={todayIso} style={{ width: "auto" }} />
                              <button type="submit" className="secondary small">Clore</button>
                            </form>
                          )}
                          {user.role === "ADMIN" && (
                            <form action={deleteSponsorshipAction}>
                              <input type="hidden" name="sponsorshipId" value={l.id} />
                              <button type="submit" className="danger small" title="Uniquement pour une saisie erronée">Supprimer</button>
                            </form>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {consultant.sponsoredBy.length === 0 && (
                <tr><td colSpan={canEditIncentives ? 6 : 5} className="muted">Aucun lien d&apos;incentive.</td></tr>
              )}
            </tbody>
          </table>

          {canEditIncentives && (
            <details className="edit mt">
              <summary>Ajouter un lien</summary>
              <form action={addSponsorshipAction} className="mt">
                <input type="hidden" name="consultantId" value={consultant.id} />
                <div className="form-grid">
                  <div>
                    <label htmlFor="type">Type</label>
                    <select id="type" name="type" required defaultValue="">
                      <option value="" disabled>Choisir…</option>
                      {SPONSORSHIP_TYPES.map((t) => <option key={t} value={t}>{SPONSORSHIP_LABELS[t]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sponsorId">Référent</label>
                    <select id="sponsorId" name="sponsorId" required defaultValue="">
                      <option value="" disabled>Choisir un consultant…</option>
                      {sponsors.map((c) => <option key={c.id} value={c.id}>{c.user.name} — {c.title}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sp-start">Début</label>
                    <input id="sp-start" name="startDate" type="date" required defaultValue={todayIso} />
                  </div>
                  <div>
                    <label htmlFor="sp-end">Fin (facultatif)</label>
                    <input id="sp-end" name="endDate" type="date" />
                  </div>
                  <div>
                    <label htmlFor="sharePercent">Part (%, facultatif)</label>
                    <input id="sharePercent" name="sharePercent" type="number" step="0.01" min="0.01" max="100" />
                  </div>
                  <div>
                    <label htmlFor="sp-notes">Notes</label>
                    <input id="sp-notes" name="notes" placeholder="Contexte, règle convenue…" />
                  </div>
                </div>
                <div className="mt"><button type="submit">Ajouter le lien</button></div>
              </form>
            </details>
          )}

          {consultant.sponsorOf.length > 0 && (
            <>
              <h3 className="mt">En tant que référent</h3>
              <table>
                <thead><tr><th>Consultant</th><th>Type</th><th>Période</th><th>Part</th></tr></thead>
                <tbody>
                  {consultant.sponsorOf.map((l) => (
                    <tr key={l.id}>
                      <td><Link href={`/profiles/${l.consultantId}`}>{l.consultant.user.name}</Link></td>
                      <td>{SPONSORSHIP_LABELS[l.type]}</td>
                      <td className="small">{fmtDate(l.startDate)} → {l.endDate ? fmtDate(l.endDate) : "…"}</td>
                      <td>{l.sharePercent != null ? `${Number(l.sharePercent)} %` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}

      <div className="panel">
        <h2>Compétences</h2>
        {consultant.skills.length === 0 ? (
          <p className="muted">Aucune compétence renseignée.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Compétence</th><th>Catégorie</th><th>Niveau</th></tr>
            </thead>
            <tbody>
              {consultant.skills.map((s) => (
                <tr key={s.skillId}>
                  <td>{s.skill.name}</td>
                  <td>{s.skill.category}</td>
                  <td>
                    <span aria-label={`niveau ${s.level} sur 5`}>
                      {"●".repeat(s.level)}
                      <span className="muted">{"○".repeat(5 - s.level)}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Certifications</h2>
        {consultant.certifications.length === 0 ? (
          <p className="muted">Aucune certification.</p>
        ) : (
          <ul>
            {consultant.certifications.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>
                {c.issuer && <span className="muted"> — {c.issuer}</span>}
                {c.obtainedAt && (
                  <span className="muted"> ({new Date(c.obtainedAt).toLocaleDateString("fr-FR")})</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="panel">
        <h2>Expériences</h2>
        {consultant.experiences.length === 0 ? (
          <p className="muted">Aucune expérience renseignée.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Projet</th><th>Client</th><th>Période</th><th>Description</th></tr>
            </thead>
            <tbody>
              {consultant.experiences.map((e) => (
                <tr key={e.id}>
                  <td>{e.title}</td>
                  <td>{e.client}</td>
                  <td className="small">
                    {new Date(e.startDate).toLocaleDateString("fr-FR")}
                    {e.endDate ? ` → ${new Date(e.endDate).toLocaleDateString("fr-FR")}` : " → en cours"}
                  </td>
                  <td className="small">{e.description ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Historique de staffing</h2>
        {consultant.staffings.length === 0 ? (
          <p className="muted">Aucune mission.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Mission</th><th>Rôle</th><th>Allocation</th><th>Période</th></tr>
            </thead>
            <tbody>
              {consultant.staffings.map((s) => (
                <tr key={s.id}>
                  <td><a href={`/missions/${s.missionId}`}>{s.mission.title}</a></td>
                  <td>{s.role}</td>
                  <td>{s.allocation} %</td>
                  <td className="small">
                    {new Date(s.startDate).toLocaleDateString("fr-FR")}
                    {s.endDate ? ` → ${new Date(s.endDate).toLocaleDateString("fr-FR")}` : " → …"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
