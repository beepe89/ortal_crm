import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { createAccountAction } from "../actions";
import { AccountFields } from "../AccountFields";

export const dynamic = "force-dynamic";

export default async function NewAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const me = await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const { error, next } = await searchParams;
  const owners = await prisma.user.findMany({
    where: { active: true, role: { in: ["ADMIN", "COMMERCIAL", "MANAGER"] } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return (
    <>
      <p className="small"><Link href="/accounts">← Comptes</Link></p>
      <h1>Nouveau compte</h1>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}
      <div className="card">
        <form action={createAccountAction}>
          {next && <input type="hidden" name="next" value={next} />}
          <AccountFields a={{ ownerId: me.role === "CONSULTANT" ? null : me.id }} owners={owners} />
          <div className="row mt">
            <button type="submit">Créer le compte</button>
            <Link href={next ?? "/accounts"}>Annuler</Link>
          </div>
        </form>
      </div>
    </>
  );
}
