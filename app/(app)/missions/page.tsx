import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  OPEN: "Ouverte",
  ACTIVE: "Active",
  ON_HOLD: "En pause",
  CLOSED: "Clôturée",
};

export default async function MissionsPage() {
  await requireStaff();
  const missions = await prisma.mission.findMany({
    include: {
      manager: true,
      opportunity: true,
      account: { select: { id: true, name: true } },
      staffings: { include: { consultant: { include: { user: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  return (
    <>
      <div className="page-head">
        <h1>Missions</h1>
        <Link className="btn" href="/missions/new">+ Nouvelle mission</Link>
      </div>
      <div className="card">
        <table className="table">
          <thead>
            <tr>
              <th>Mission</th>
              <th>Compte</th>
              <th>Statut</th>
              <th>Période</th>
              <th>Manager</th>
              <th>Staffing</th>
            </tr>
          </thead>
          <tbody>
            {missions.map((m) => (
              <tr key={m.id}>
                <td>
                  <Link href={`/missions/${m.id}`}>{m.title}</Link>
                  {m.opportunity && (
                    <div className="muted small">Opp. : <Link href={`/opportunities/${m.opportunity.id}`}>{m.opportunity.title}</Link></div>
                  )}
                </td>
                <td><Link href={`/accounts/${m.account.id}`}>{m.account.name}</Link></td>
                <td><span className={`badge ${m.status}`}>{STATUS_LABELS[m.status]}</span></td>
                <td className="small">
                  {new Date(m.startDate).toLocaleDateString("fr-FR")}
                  {m.endDate ? ` → ${new Date(m.endDate).toLocaleDateString("fr-FR")}` : " → …"}
                </td>
                <td>{m.manager.name}</td>
                <td className="small">
                  {m.staffings.length === 0
                    ? "—"
                    : m.staffings.map((s) => `${s.consultant.user.name} (${s.allocation} %)`).join(", ")}
                </td>
              </tr>
            ))}
            {missions.length === 0 && (
              <tr><td colSpan={6} className="muted">Aucune mission pour le moment.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
