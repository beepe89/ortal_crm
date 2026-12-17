import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { parseWeekStart, formatWeekLabel, addDays } from "@/lib/weeks";
import {
  addEntryAction,
  deleteEntryAction,
  submitTimesheetAction,
  approveTimesheetAction,
  rejectTimesheetAction,
} from "./actions";

export const dynamic = "force-dynamic";

const TS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  SUBMITTED: "Soumis",
  APPROVED: "Approuvé",
  REJECTED: "Refusé",
};

export default async function TimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; error?: string }>;
}) {
  const user = await requireUser();
  const { week, error } = await searchParams;
  const weekStart = parseWeekStart(week);
  const isManager = ["ADMIN", "MANAGER"].includes(user.role);

  const consultant = await prisma.consultant.findUnique({
    where: { userId: user.id },
    include: {
      staffings: {
        where: {
          startDate: { lte: addDays(weekStart, 6) },
          OR: [{ endDate: null }, { endDate: { gte: weekStart } }],
        },
        include: { mission: true },
      },
    },
  });

  const myTimesheets = consultant
    ? await prisma.timesheet.findMany({
        where: { consultantId: consultant.id },
        include: { entries: { include: { mission: true } }, approver: true },
        orderBy: { weekStart: "desc" },
      })
    : [];

  async function loadCurrentTS(consultantId: string) {
    return prisma.timesheet.findUnique({
      where: { consultantId_weekStart: { consultantId, weekStart } },
      include: { entries: { include: { mission: true }, orderBy: { date: "asc" } } },
    });
  }
  const currentTS = consultant ? await loadCurrentTS(consultant.id) : null;

  const pending = isManager
    ? await prisma.timesheet.findMany({
        // ses propres timesheets sont validés par un autre manager
        where: { status: "SUBMITTED", consultant: { userId: { not: user.id } } },
        include: {
          consultant: { include: { user: true } },
          entries: { include: { mission: true } },
        },
        orderBy: { submittedAt: "asc" },
      })
    : [];

  // Pas encore de timesheet pour la semaine = brouillon vide ; un timesheet refusé redevient modifiable
  const editable = !currentTS || currentTS.status === "DRAFT" || currentTS.status === "REJECTED";

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const totalHours = currentTS?.entries.reduce((sum, e) => sum + Number(e.hours), 0) ?? 0;

  return (
    <>
      <h1>Timesheets</h1>
      {error && <div className="error-box" role="alert">{error}</div>}

      {isManager && (
        <div className="panel">
          <h2>À valider ({pending.length})</h2>
          {pending.length === 0 ? (
            <p className="muted">Aucun timesheet en attente de validation.</p>
          ) : (
            <table>
              <thead>
                <tr><th>Consultant</th><th>Semaine</th><th>Heures</th><th>Soumis le</th><th></th></tr>
              </thead>
              <tbody>
                {pending.map((t) => (
                  <tr key={t.id}>
                    <td>{t.consultant.user.name}</td>
                    <td className="small">{formatWeekLabel(new Date(t.weekStart))}</td>
                    <td>{t.entries.reduce((s, e) => s + Number(e.hours), 0)} h</td>
                    <td className="small">
                      {t.submittedAt ? new Date(t.submittedAt).toLocaleString("fr-FR") : "—"}
                    </td>
                    <td>
                      <details>
                        <summary className="small">Détail</summary>
                        <table className="mt">
                          <thead>
                            <tr><th>Date</th><th>Mission</th><th>Heures</th><th>Commentaire</th></tr>
                          </thead>
                          <tbody>
                            {t.entries.map((e) => (
                              <tr key={e.id}>
                                <td className="small">{new Date(e.date).toLocaleDateString("fr-FR", { timeZone: "UTC" })}</td>
                                <td className="small">{e.mission?.title ?? "—"}</td>
                                <td>{Number(e.hours)} h</td>
                                <td className="small">{e.comment ?? "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                      <div className="row mt">
                        <form action={approveTimesheetAction}>
                          <input type="hidden" name="timesheetId" value={t.id} />
                          <button className="small" type="submit">Approuver</button>
                        </form>
                        <form action={rejectTimesheetAction}>
                          <input type="hidden" name="timesheetId" value={t.id} />
                          <button className="danger small" type="submit">Refuser</button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {consultant ? (
        <>
          <div className="panel">
            <div className="row space-between mb">
              <h2>{formatWeekLabel(weekStart)}</h2>
              <div className="row">
                <Link className="btn secondary small" href={`/timesheets?week=${addDays(weekStart, -7).toISOString().slice(0, 10)}`}>
                  ← Semaine précédente
                </Link>
                <Link className="btn secondary small" href={`/timesheets?week=${addDays(weekStart, 7).toISOString().slice(0, 10)}`}>
                  Semaine suivante →
                </Link>
              </div>
            </div>

            <p className="muted small">
              Statut : <span className={`badge ${currentTS?.status ?? "DRAFT"}`}>{TS_LABELS[currentTS?.status ?? "DRAFT"]}</span>
              {" "}— Total saisi : <strong>{totalHours} h</strong> / 35 h
            </p>

            <table>
              <thead>
                <tr><th>Date</th><th>Mission</th><th>Heures</th><th>Commentaire</th><th></th></tr>
              </thead>
              <tbody>
                {currentTS?.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="small">{new Date(e.date).toLocaleDateString("fr-FR", { timeZone: "UTC" })}</td>
                    <td className="small">{e.mission?.title ?? "—"}</td>
                    <td>{Number(e.hours)} h</td>
                    <td className="small">{e.comment ?? "—"}</td>
                    <td>
                      {editable && (
                        <form action={deleteEntryAction}>
                          <input type="hidden" name="entryId" value={e.id} />
                          <input type="hidden" name="week" value={weekStart.toISOString().slice(0, 10)} />
                          <button className="danger small" type="submit">Supprimer</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
                {(!currentTS || currentTS.entries.length === 0) && (
                  <tr><td colSpan={5} className="muted">Aucune saisie pour cette semaine.</td></tr>
                )}
              </tbody>
            </table>

            {editable && (
              <form action={addEntryAction} className="mt">
                <input type="hidden" name="week" value={weekStart.toISOString().slice(0, 10)} />
                <div className="form-grid">
                  <div>
                    <label htmlFor="date">Jour</label>
                    <select id="date" name="date" defaultValue={weekStart.toISOString().slice(0, 10)}>
                      {weekDays.map((d) => (
                        <option key={d.toISOString()} value={d.toISOString().slice(0, 10)}>
                          {d.toLocaleDateString("fr-FR", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" })}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="missionId">Mission</label>
                    <select id="missionId" name="missionId" defaultValue="">
                      <option value="">— Hors mission —</option>
                      {consultant.staffings.map((s) => (
                        <option key={s.id} value={s.missionId}>{s.mission.title}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="hours">Heures</label>
                    <input id="hours" name="hours" type="number" step="0.5" min="0" max="24" required />
                  </div>
                  <div>
                    <label htmlFor="comment">Commentaire</label>
                    <input id="comment" name="comment" />
                  </div>
                </div>
                <div className="mt row">
                  <button type="submit">Ajouter</button>
                </div>
              </form>
            )}

            {editable && currentTS && currentTS.entries.length > 0 && (
              <form action={submitTimesheetAction} className="mt">
                <input type="hidden" name="week" value={weekStart.toISOString().slice(0, 10)} />
                <button type="submit">{currentTS.status === "REJECTED" ? "Soumettre à nouveau" : "Soumettre à validation"}</button>
              </form>
            )}
          </div>

          <div className="panel">
            <h2>Mes timesheets</h2>
            <table>
              <thead>
                <tr><th>Semaine</th><th>Statut</th><th>Heures</th><th>Validé par</th></tr>
              </thead>
              <tbody>
                {myTimesheets.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/timesheets?week=${new Date(t.weekStart).toISOString().slice(0, 10)}`}>
                        {formatWeekLabel(new Date(t.weekStart))}
                      </Link>
                    </td>
                    <td><span className={`badge ${t.status}`}>{TS_LABELS[t.status]}</span></td>
                    <td>{t.entries.reduce((s, e) => s + Number(e.hours), 0)} h</td>
                    <td className="small">{t.approver?.name ?? "—"}</td>
                  </tr>
                ))}
                {myTimesheets.length === 0 && (
                  <tr><td colSpan={4} className="muted">Aucun timesheet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="panel">
          <p className="muted">Vous n&apos;avez pas de profil consultant associé : la saisie de timesheets n&apos;est pas disponible.</p>
        </div>
      )}
    </>
  );
}
