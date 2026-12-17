import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const user = await requireUser();
  const { notice } = await searchParams;
  const consultant = await prisma.consultant.findUnique({ where: { userId: user.id } });

  const [openOpps, activeMissions, pendingTS, profiles, myTS] = await Promise.all([
    prisma.opportunity.count({
      where: { stage: { in: ["LEAD", "QUALIFIED", "PROPOSAL", "NEGOTIATION"] } },
    }),
    prisma.mission.count({ where: { status: "ACTIVE" } }),
    prisma.timesheet.count({ where: { status: "SUBMITTED" } }),
    prisma.consultant.count({ where: { active: true } }),
    consultant
      ? prisma.timesheet.count({ where: { consultantId: consultant.id, status: "DRAFT" } })
      : Promise.resolve(0),
  ]);

  return (
    <>
      <h1>Tableau de bord</h1>
      {notice === "password" && <div className="notice-box">Mot de passe mis à jour.</div>}
      <div className="kpi-grid mb">
        <div className="kpi">
          <div className="value">{openOpps}</div>
          <div className="label">Opportunités en cours</div>
        </div>
        <div className="kpi">
          <div className="value">{activeMissions}</div>
          <div className="label">Missions actives</div>
        </div>
        <div className="kpi">
          <div className="value">{profiles}</div>
          <div className="label">Consultants actifs</div>
        </div>
        <div className="kpi">
          <div className="value">{pendingTS}</div>
          <div className="label">Timesheets à valider</div>
        </div>
        {consultant && (
          <div className="kpi">
            <div className="value">{myTS}</div>
            <div className="label">Mes brouillons de TS</div>
          </div>
        )}
      </div>

      <div className="panel">
        <h2>Accès rapides</h2>
        <div className="row">
          <Link className="btn" href="/opportunities/new">Nouvelle opportunité</Link>
          <Link className="btn" href="/missions/new">Nouvelle mission</Link>
          <Link className="btn" href="/profiles">Bibliothèque de profils</Link>
          <Link className="btn" href="/timesheets">Saisir mes temps</Link>
        </div>
      </div>
    </>
  );
}
