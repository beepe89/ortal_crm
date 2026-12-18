import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { createMissionAction } from "./actions";
import { MissionFields } from "../MissionFields";

export const dynamic = "force-dynamic";

export default async function NewMissionPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; opportunityId?: string }>;
}) {
  const me = await requireRole("ADMIN", "MANAGER");
  const { error, opportunityId } = await searchParams;
  const [managers, opportunities, accounts] = await Promise.all([
    prisma.user.findMany({ where: { active: true, role: { in: ["ADMIN", "MANAGER"] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.opportunity.findMany({
      // "Proposer" from an opportunity page pre-selects it, whatever its stage
      where: { OR: [{ stage: { in: ["PROPOSAL", "NEGOTIATION", "WON"] } }, ...(opportunityId ? [{ id: opportunityId }] : [])] },
      include: { account: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.account.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
      <p className="small" style={{ margin: 0 }}><Link href="/missions">← Missions</Link></p>
      <h1>Nouvelle mission</h1>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}
      <div className="card">
        <form action={createMissionAction}>
          <MissionFields m={{ managerId: managers.some((u) => u.id === me.id) ? me.id : undefined, opportunityId: opportunities.some((o) => o.id === opportunityId) ? opportunityId : undefined }} accounts={accounts} opportunities={opportunities} managers={managers} />
          <div className="mt row">
            <button type="submit">Créer la mission</button>
            <Link className="btn secondary" href="/missions">Annuler</Link>
          </div>
        </form>
      </div>
    </>
  );
}
