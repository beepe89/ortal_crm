import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { ACCOUNT_STATUSES, ACCOUNT_STATUS_LABELS, isIn } from "@/lib/crm";

export const dynamic = "force-dynamic";

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const user = await requireStaff();
  const { q = "", status = "" } = await searchParams;
  const canEdit = ["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role);

  const where: Prisma.AccountWhereInput = {};
  if (q.trim()) where.name = { contains: q.trim(), mode: "insensitive" };
  if (isIn(ACCOUNT_STATUSES, status)) where.status = status;

  const accounts = await prisma.account.findMany({
    where,
    include: {
      owner: { select: { name: true } },
      _count: { select: { contacts: { where: { active: true } }, missions: true } },
      opportunities: { where: { stage: { notIn: ["WON", "LOST"] } }, select: { id: true } },
    },
    orderBy: { name: "asc" },
  });

  return (
    <>
      <div className="page-head">
        <h1 style={{ margin: 0 }}>Comptes</h1>
        {canEdit && <Link className="btn" href="/accounts/new">Nouveau compte</Link>}
      </div>
      <div className="card">
        <form className="filters" method="get" style={{ gridTemplateColumns: "2fr 1fr auto" }}>
          <div>
            <label htmlFor="q">Recherche</label>
            <input id="q" name="q" defaultValue={q} placeholder="Nom du compte" />
          </div>
          <div>
            <label htmlFor="status">Statut</label>
            <select id="status" name="status" defaultValue={status}>
              <option value="">Tous</option>
              {ACCOUNT_STATUSES.map((s) => <option key={s} value={s}>{ACCOUNT_STATUS_LABELS[s]}</option>)}
            </select>
          </div>
          <button type="submit" className="secondary">Filtrer</button>
        </form>
      </div>
      <div className="card">
        <table className="table">
          <thead>
            <tr><th>Compte</th><th>Statut</th><th>Responsable</th><th>Contacts</th><th>Opp. en cours</th><th>Missions</th></tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td>
                  <Link href={`/accounts/${a.id}`}><strong>{a.name}</strong></Link>
                  {(a.sector || a.city) && <div className="muted small">{[a.sector, a.city].filter(Boolean).join(" · ")}</div>}
                </td>
                <td><span className={`badge ACC_${a.status}`}>{ACCOUNT_STATUS_LABELS[a.status]}</span></td>
                <td className="small">{a.owner?.name ?? "—"}</td>
                <td>{a._count.contacts}</td>
                <td>{a.opportunities.length}</td>
                <td>{a._count.missions}</td>
              </tr>
            ))}
            {accounts.length === 0 && <tr><td colSpan={6} className="muted">Aucun compte ne correspond.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
