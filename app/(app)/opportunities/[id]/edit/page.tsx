import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { OpportunityFields } from "../../OpportunityFields";
import { updateOpportunityAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function EditOpportunityPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const { id } = await params;
  const { error } = await searchParams;

  const o = await prisma.opportunity.findUnique({
    where: { id },
    include: { requiredSkills: true, _count: { select: { missions: true, contacts: true } } },
  });
  if (!o) notFound();

  const [skills, owners, accounts] = await Promise.all([
    prisma.skill.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    prisma.user.findMany({
      // le responsable actuel reste proposé même s'il a changé de rôle ou été désactivé
      where: { OR: [{ active: true, role: { in: ["ADMIN", "COMMERCIAL", "MANAGER"] } }, { id: o.ownerId }] },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.account.findMany({ where: { OR: [{ status: { not: "INACTIVE" } }, { id: o.accountId }] }, orderBy: { name: "asc" } }),
  ]);

  const accountLocked =
    o._count.missions > 0 ? "Compte figé : des missions sont rattachées à cette opportunité." : undefined;

  return (
    <>
      <p className="small"><Link href={`/opportunities/${o.id}`}>← {o.title}</Link></p>
      <h1>Modifier l&apos;opportunité</h1>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}
      <div className="card">
        <form action={updateOpportunityAction}>
          <input type="hidden" name="opportunityId" value={o.id} />
          <OpportunityFields
            o={{
              title: o.title,
              accountId: o.accountId,
              source: o.source,
              stage: o.stage,
              ownerId: o.ownerId,
              estimatedAmount: o.estimatedAmount === null ? null : Number(o.estimatedAmount),
              probability: o.probability,
              expectedStart: o.expectedStart ? o.expectedStart.toISOString().slice(0, 10) : null,
              durationMonths: o.durationMonths,
              description: o.description,
              skills: Object.fromEntries(o.requiredSkills.map((r) => [r.skillId, { level: r.levelRequired, headcount: r.headcount }])),
            }}
            accounts={accounts}
            owners={owners}
            skills={skills}
            accountLocked={accountLocked}
          />
          {!accountLocked && o._count.contacts > 0 && (
            <p className="muted small mt">Changer de compte retire les {o._count.contacts} contact(s) associé(s), qui appartiennent à l&apos;ancien compte.</p>
          )}
          <div className="mt row">
            <button type="submit">Enregistrer</button>
            <Link className="btn secondary" href={`/opportunities/${o.id}`}>Annuler</Link>
          </div>
        </form>
      </div>
    </>
  );
}
