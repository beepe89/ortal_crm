import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { skillLevelLabel } from "@/lib/skill-levels";

export const dynamic = "force-dynamic";

const STAGE_LABELS: Record<string, string> = {
  LEAD: "Prospect",
  QUALIFIED: "Qualifiée",
  PROPOSAL: "Proposition",
  NEGOTIATION: "Négociation",
  WON: "Gagnée",
  LOST: "Perdue",
};

const FILTERS = ["LEAD", "QUALIFIED", "PROPOSAL", "NEGOTIATION", "WON", "LOST"] as const;

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<{ stage?: string }> }) {
  await requireStaff();
  const { stage } = await searchParams;
  const filter = (FILTERS as readonly string[]).includes(stage ?? "") ? (stage as (typeof FILTERS)[number]) : null;
  const counts = await prisma.opportunity.groupBy({ by: ["stage"], _count: true });
  const opportunities = await prisma.opportunity.findMany({
    where: filter ? { stage: filter } : {},
    include: { owner: true, account: { select: { id: true, name: true } }, requiredSkills: { include: { skill: true } } },
    orderBy: { createdAt: "desc" },
  });

  return (
    <>
      <div className="page-head">
        <h1>Opportunités</h1>
        <Link className="btn" href="/opportunities/new">+ Nouvelle opportunité</Link>
      </div>
      <nav className="segmented" aria-label="Filtrer par étape" style={{ alignSelf: "flex-start" }}>
        <Link href="/opportunities" aria-current={!filter ? "true" : undefined}>Toutes <span className="num">{counts.reduce((t, c) => t + c._count, 0)}</span></Link>
        {FILTERS.map((f) => (
          <Link key={f} href={`/opportunities?stage=${f}`} aria-current={filter === f ? "true" : undefined}>
            {STAGE_LABELS[f]} <span className="num">{counts.find((c) => c.stage === f)?._count ?? 0}</span>
          </Link>
        ))}
      </nav>
      <div className="card card--flush">
        <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Opportunité</th>
              <th>Compte</th>
              <th>Étape</th>
              <th>Montant estimé</th>
              <th>Probabilité</th>
              <th>Commercial</th>
              <th>Compétences requises</th>
            </tr>
          </thead>
          <tbody>
            {opportunities.map((o) => (
              <tr key={o.id}>
                <td>
                  <Link href={`/opportunities/${o.id}`}>{o.title}</Link>
                </td>
                <td><Link href={`/accounts/${o.account.id}`}>{o.account.name}</Link></td>
                <td>
                  <span className={`badge ${o.stage}`}>{STAGE_LABELS[o.stage]}</span>
                </td>
                <td>{o.estimatedAmount ? `${Number(o.estimatedAmount).toLocaleString("fr-FR")} €` : "—"}</td>
                <td>{o.probability != null ? `${o.probability} %` : "—"}</td>
                <td>{o.owner.name}</td>
                <td className="small muted">
                  {o.requiredSkills.length === 0
                    ? "—"
                    : o.requiredSkills
                        .map((r) => `${r.skill.name} (${skillLevelLabel(r.levelRequired)}${r.headcount > 1 ? ` ×${r.headcount}` : ""})`)
                        .join(", ")}
                </td>
              </tr>
            ))}
            {opportunities.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">Aucune opportunité pour le moment.</td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </div>
    </>
  );
}
