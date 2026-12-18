import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { createOpportunityAction } from "./actions";
import { OpportunityFields } from "../OpportunityFields";

export const dynamic = "force-dynamic";

export default async function NewOpportunityPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; account?: string }>;
}) {
  const me = await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const { error, account } = await searchParams;
  const [skills, owners, accounts] = await Promise.all([
    prisma.skill.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    prisma.user.findMany({
      where: { active: true, role: { in: ["ADMIN", "COMMERCIAL", "MANAGER"] } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.account.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
      <p className="small"><Link href="/opportunities">← Opportunités</Link></p>
      <h1>Nouvelle opportunité</h1>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}
      <div className="card">
        <form action={createOpportunityAction}>
          <OpportunityFields
            o={{ accountId: account, ownerId: me.id }}
            accounts={accounts}
            owners={owners}
            skills={skills}
            newAccountNext="/opportunities/new"
          />
          <div className="mt row">
            <button type="submit">Créer l&apos;opportunité</button>
            <Link className="btn secondary" href="/opportunities">Annuler</Link>
          </div>
        </form>
      </div>
    </>
  );
}
