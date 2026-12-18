import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { ContactLinks } from "../../contacts/ContactLinks";
import { History } from "@/components/History";
import { MISSION_STATUS_LABELS } from "@/lib/missions";
import { addStaffingAction, updateMissionStatusAction, removeStaffingAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  OPEN: "Ouverte",
  ACTIVE: "Active",
  ON_HOLD: "En pause",
  CLOSED: "Clôturée",
};

export default async function MissionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { error, saved } = await searchParams;

  const mission = await prisma.mission.findUnique({
    where: { id },
    include: {
      manager: true,
      opportunity: true,
      account: true,
      contacts: { include: { contact: true }, orderBy: { contact: { lastName: "asc" } } },
      staffings: {
        include: { consultant: { include: { user: true } } },
        orderBy: { startDate: "asc" },
      },
    },
  });
  if (!mission) notFound();

  const canManage = ["ADMIN", "MANAGER"].includes(user.role);
  const consultants = canManage
    ? await prisma.consultant.findMany({
        where: { active: true },
        include: { user: true },
        orderBy: { user: { name: "asc" } },
      })
    : [];

  return (
    <>
      {error && <div className="error-box" role="alert">{error}</div>}
      {saved && <div className="notice-box" role="status">Mission enregistrée.</div>}
      <div className="row space-between mb">
        <h1>{mission.title}</h1>
        <div className="row">
          <span className={`badge ${mission.status}`}>{STATUS_LABELS[mission.status]}</span>
          {canManage && <Link className="btn" href={`/missions/${mission.id}/edit`}>Modifier la mission</Link>}
        </div>
      </div>

      <div className="panel">
        <h2>Détails</h2>
        <div className="form-grid">
          <div><span className="muted small">Compte</span><br /><Link href={`/accounts/${mission.account.id}`}>{mission.account.name}</Link></div>
          <div><span className="muted small">Manager</span><br />{mission.manager.name}</div>
          <div>
            <span className="muted small">Période</span><br />
            {new Date(mission.startDate).toLocaleDateString("fr-FR")}
            {mission.endDate ? ` → ${new Date(mission.endDate).toLocaleDateString("fr-FR")}` : " → …"}
          </div>
          <div>
            <span className="muted small">Budget</span><br />
            {mission.budget ? `${Number(mission.budget).toLocaleString("fr-FR")} €` : "—"}
          </div>
          {mission.opportunity && (
            <div>
              <span className="muted small">Opportunité liée</span><br />
              <Link href={`/opportunities/${mission.opportunity.id}`}>{mission.opportunity.title}</Link>
            </div>
          )}
          <div className="full"><span className="muted small">Description</span><br />{mission.description ?? "—"}</div>
        </div>

        {canManage && (
          <form action={updateMissionStatusAction} className="mt row">
            <input type="hidden" name="missionId" value={mission.id} />
            <select key={mission.status} name="status" defaultValue={mission.status}>
              {Object.entries(STATUS_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <button className="secondary" type="submit">Changer le statut</button>
          </form>
        )}
      </div>

      <ContactLinks
        kind="mission"
        entityId={mission.id}
        account={mission.account}
        links={mission.contacts}
        canEdit={["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role)}
      />

      <div className="panel">
        <h2>Staffing</h2>
        <table>
          <thead>
            <tr>
              <th>Consultant</th><th>Rôle</th><th>Allocation</th><th>Période</th><th>TJM</th><th></th>
            </tr>
          </thead>
          <tbody>
            {mission.staffings.map((s) => (
              <tr key={s.id}>
                <td><Link href={`/profiles/${s.consultantId}`}>{s.consultant.user.name}</Link></td>
                <td>{s.role}</td>
                <td>{s.allocation} %</td>
                <td className="small">
                  {new Date(s.startDate).toLocaleDateString("fr-FR")}
                  {s.endDate ? ` → ${new Date(s.endDate).toLocaleDateString("fr-FR")}` : " → …"}
                </td>
                <td>{s.dailyRate ? `${Number(s.dailyRate).toLocaleString("fr-FR")} €` : "—"}</td>
                <td>
                  {canManage && (
                    <form action={removeStaffingAction}>
                      <input type="hidden" name="staffingId" value={s.id} />
                      <input type="hidden" name="missionId" value={mission.id} />
                      <button className="danger small" type="submit">Retirer</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
            {mission.staffings.length === 0 && (
              <tr><td colSpan={6} className="muted">Aucun consultant staffé.</td></tr>
            )}
          </tbody>
        </table>

        {canManage && (
          <form action={addStaffingAction} className="mt">
            <input type="hidden" name="missionId" value={mission.id} />
            <div className="form-grid">
              <div>
                <label htmlFor="consultantId">Consultant</label>
                <select id="consultantId" name="consultantId" required>
                  {consultants.map((c) => (
                    <option key={c.id} value={c.id}>{c.user.name} — {c.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="role">Rôle sur la mission</label>
                <input id="role" name="role" required placeholder="Chef de projet, expert FI…" />
              </div>
              <div>
                <label htmlFor="allocation">Allocation (%)</label>
                <input id="allocation" name="allocation" type="number" min="1" max="100" defaultValue="100" required />
              </div>
              <div>
                <label htmlFor="dailyRate">TJM (€)</label>
                <input id="dailyRate" name="dailyRate" type="number" step="0.01" min="0" />
              </div>
              <div>
                <label htmlFor="startDate">Début</label>
                <input id="startDate" name="startDate" type="date" required />
              </div>
              <div>
                <label htmlFor="endDate">Fin</label>
                <input id="endDate" name="endDate" type="date" />
              </div>
            </div>
            <div className="mt"><button type="submit">Staffer le consultant</button></div>
          </form>
        )}
      </div>
      {canManage && <History targetType="Mission" targetId={mission.id} labels={{ status: MISSION_STATUS_LABELS }} />}
    </>
  );
}
