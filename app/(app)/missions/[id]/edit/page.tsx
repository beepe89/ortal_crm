import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { MissionFields } from "../../MissionFields";
import { updateMissionAction } from "../actions";

export const dynamic = "force-dynamic";

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export default async function EditMissionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  await requireRole("ADMIN", "MANAGER");
  const { id } = await params;
  const { error } = await searchParams;

  const mission = await prisma.mission.findUnique({ where: { id }, include: { _count: { select: { contacts: true } } } });
  if (!mission) notFound();
  const declared = await prisma.activityEntry.count({ where: { staffing: { missionId: id } } });

  const [managers, opportunities, accounts] = await Promise.all([
    prisma.user.findMany({
      // le manager actuel reste proposé même s'il a changé de rôle ou été désactivé
      where: { OR: [{ active: true, role: { in: ["ADMIN", "MANAGER"] } }, { id: mission.managerId }] },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.opportunity.findMany({
      where: { OR: [{ stage: { in: ["PROPOSAL", "NEGOTIATION", "WON"] } }, { id: mission.opportunityId ?? "" }] },
      include: { account: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.account.findMany({ where: { OR: [{ status: { not: "INACTIVE" } }, { id: mission.accountId }] }, orderBy: { name: "asc" } }),
  ]);

  // Des jours déclarés sont rattachés au client de la mission (exports, validation) : on ne change plus son compte.
  const accountLocked =
    declared > 0 ? `Compte et opportunité figés : ${declared} jour(s) ont déjà été déclarés sur cette mission.` : undefined;

  return (
    <>
      <p className="small" style={{ margin: 0 }}><Link href={`/missions/${mission.id}`}>← {mission.title}</Link></p>
      <h1>Modifier la mission</h1>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}
      <div className="card">
        <form action={updateMissionAction}>
          <input type="hidden" name="missionId" value={mission.id} />
          <MissionFields
            m={{
              title: mission.title,
              accountId: mission.accountId,
              opportunityId: mission.opportunityId,
              status: mission.status,
              managerId: mission.managerId,
              startDate: day(mission.startDate),
              endDate: day(mission.endDate),
              budget: mission.budget === null ? null : Number(mission.budget),
              description: mission.description,
            }}
            accounts={accounts}
            opportunities={opportunities}
            managers={managers}
            accountLocked={accountLocked}
          />
          {!accountLocked && mission._count.contacts > 0 && (
            <p className="muted small mt">Changer de compte retire les {mission._count.contacts} contact(s) associé(s), qui appartiennent à l&apos;ancien compte.</p>
          )}
          <div className="mt row">
            <button type="submit">Enregistrer</button>
            <Link className="btn secondary" href={`/missions/${mission.id}`}>Annuler</Link>
          </div>
        </form>
      </div>
    </>
  );
}
