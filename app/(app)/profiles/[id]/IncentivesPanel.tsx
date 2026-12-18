import Link from "next/link";
import type { Role } from "@prisma/client";
import { SPONSORSHIP_LABELS, SPONSORSHIP_TYPES, fmtDate } from "@/lib/crm";
import { addSponsorshipAction, closeSponsorshipAction, deleteSponsorshipAction } from "./actions";

// Incentive links of a consultant (hidden unless FEATURE_INCENTIVES=true).

type Link_ = { id: string; type: keyof typeof SPONSORSHIP_LABELS; startDate: Date; endDate: Date | null; sharePercent: unknown; notes: string | null };

function linkState(start: Date, end: Date | null, today: Date) {
  if (start > today) return "À venir";
  if (end && end < today) return "Clos";
  return "En cours";
}

export function IncentivesPanel({
  consultant,
  sponsors,
  canEditIncentives,
  user,
  today,
}: {
  consultant: {
    id: string;
    user: { name: string };
    sponsoredBy: (Link_ & { sponsorId: string; sponsor: { user: { name: string } } })[];
    sponsorOf: (Link_ & { consultantId: string; consultant: { user: { name: string } } })[];
  };
  sponsors: { id: string; title: string; user: { name: string } }[];
  canEditIncentives: boolean;
  user: { role: Role };
  today: Date;
}) {
  const todayIso = today.toISOString().slice(0, 10);
  return (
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
  );
}
