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
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="eyebrow">Bonjour {user.name.split(" ")[0]}</span>
          <h1>Tableau de bord</h1>
        </div>
      </header>
      {notice === "password" && <div className="notice-box">Mot de passe mis à jour.</div>}
      <div className="kpi-grid">
        <div className="card kpi">
          <div className="kpi-label">Opportunités en cours</div>
          <div className="kpi-value">{openOpps}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Missions actives</div>
          <div className="kpi-value">{activeMissions}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Consultants actifs</div>
          <div className="kpi-value">{profiles}</div>
        </div>
        {user.role === "ADMIN" && (
          <Link className="card kpi" href={`/activity?month=${formatMonth(month)}`} style={{ color: "inherit" }}>
            <div className="kpi-label">Rapports à valider</div>
            <div className="kpi-value">{toValidate}</div>
          </Link>
        )}
        {consultant && user.role !== "COMMERCIAL" && (
          <Link className="card kpi" href={`/activity/${formatMonth(month)}`} style={{ color: "inherit" }}>
            <div className="kpi-label">Mon rapport de {monthLabel(month)}</div>
            <div className="kpi-value" style={{ fontSize: 22 }}>{myReport ? STATUS_LABELS[myReport.status] : "À saisir"}</div>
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
