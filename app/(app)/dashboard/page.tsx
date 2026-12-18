import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { formatMonth, monthLabel, monthOf } from "@/lib/calendar";
import { STATUS_LABELS } from "@/lib/activity";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const user = await requireUser();
  const { notice } = await searchParams;
  const consultant = await prisma.consultant.findUnique({ where: { userId: user.id } });

  const month = monthOf(new Date());
  const [openOpps, activeMissions, toValidate, profiles, myReport] = await Promise.all([
    prisma.opportunity.count({
      where: { stage: { in: ["LEAD", "QUALIFIED", "PROPOSAL", "NEGOTIATION"] } },
    }),
    prisma.mission.count({ where: { status: "ACTIVE" } }),
    prisma.activityReport.count({ where: { status: "SUBMITTED" } }),
    prisma.consultant.count({ where: { active: true } }),
    consultant
      ? prisma.activityReport.findUnique({ where: { consultantId_month: { consultantId: consultant.id, month } } })
      : Promise.resolve(null),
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
        {user.role === "ADMIN" && (
          <Link className="kpi" href={`/activity?month=${formatMonth(month)}`} style={{ color: "inherit", textDecoration: "none" }}>
            <div className="value">{toValidate}</div>
            <div className="label">Rapports à valider</div>
          </Link>
        )}
        {consultant && user.role !== "COMMERCIAL" && (
          <Link className="kpi" href={`/activity/${formatMonth(month)}`} style={{ color: "inherit", textDecoration: "none" }}>
            <div className="value" style={{ fontSize: 20 }}>{myReport ? STATUS_LABELS[myReport.status] : "À saisir"}</div>
            <div className="label">Mon rapport de {monthLabel(month)}</div>
          </Link>
        )}
      </div>

      <div className="panel">
        <h2>Accès rapides</h2>
        <div className="row">
          <Link className="btn" href="/opportunities/new">Nouvelle opportunité</Link>
          <Link className="btn" href="/missions/new">Nouvelle mission</Link>
          <Link className="btn" href="/profiles">Bibliothèque de profils</Link>
          <Link className="btn" href={`/activity/${formatMonth(month)}`}>Mon compte rendu d&apos;activité</Link>
        </div>
      </div>
    </>
  );
}
