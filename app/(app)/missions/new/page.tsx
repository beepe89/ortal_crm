import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { createMissionAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function NewMissionPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  await requireRole("ADMIN", "MANAGER");
  const [managers, opportunities, accounts] = await Promise.all([
    prisma.user.findMany({ where: { active: true, role: { in: ["ADMIN", "MANAGER"] } }, orderBy: { name: "asc" } }),
    prisma.opportunity.findMany({
      where: { stage: { in: ["PROPOSAL", "NEGOTIATION", "WON"] } },
      include: { account: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.account.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
      <h1>Nouvelle mission</h1>
      {error && <div className="error-box" role="alert">{error}</div>}
      <div className="panel">
        <form action={createMissionAction}>
          <div className="form-grid">
            <div className="full">
              <label htmlFor="title">Titre</label>
              <input id="title" name="title" required />
            </div>
            <div>
              <label htmlFor="accountId">Compte (si pas d&apos;opportunité liée)</label>
              <select id="accountId" name="accountId" defaultValue="">
                <option value="">— Celui de l&apos;opportunité —</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="opportunityId">Opportunité liée (optionnel)</label>
              <select id="opportunityId" name="opportunityId" defaultValue="">
                <option value="">— Aucune —</option>
                {opportunities.map((o) => (
                  <option key={o.id} value={o.id}>{o.title} — {o.account.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="status">Statut</label>
              <select id="status" name="status" defaultValue="DRAFT">
                <option value="DRAFT">Brouillon</option>
                <option value="OPEN">Ouverte</option>
                <option value="ACTIVE">Active</option>
                <option value="ON_HOLD">En pause</option>
                <option value="CLOSED">Clôturée</option>
              </select>
            </div>
            <div>
              <label htmlFor="managerId">Manager</label>
              <select id="managerId" name="managerId" required defaultValue={managers[0]?.id}>
                {managers.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="startDate">Date de début</label>
              <input id="startDate" name="startDate" type="date" required />
            </div>
            <div>
              <label htmlFor="endDate">Date de fin prévue</label>
              <input id="endDate" name="endDate" type="date" />
            </div>
            <div>
              <label htmlFor="budget">Budget (€)</label>
              <input id="budget" name="budget" type="number" step="0.01" min="0" />
            </div>
            <div className="full">
              <label htmlFor="description">Description</label>
              <textarea id="description" name="description" />
            </div>
          </div>
          <div className="mt row">
            <button type="submit">Créer la mission</button>
            <a className="btn secondary" href="/missions">Annuler</a>
          </div>
        </form>
      </div>
    </>
  );
}
