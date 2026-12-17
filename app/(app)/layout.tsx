import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { incentivesEnabled } from "@/lib/features";
import { logoutAction } from "./actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();


  return (
    <>
      <nav className="topnav">
        <span className="brand-name">Ortal CRM</span>
        <Link href="/dashboard">Tableau de bord</Link>
        <Link href="/accounts">Comptes</Link>
        <Link href="/opportunities">Opportunités</Link>
        <Link href="/missions">Missions</Link>
        <Link href="/profiles">Profils</Link>
        <Link href="/timesheets">Timesheets</Link>
        {incentivesEnabled() && ["ADMIN", "MANAGER"].includes(user.role) && <Link href="/incentives">Incentives</Link>}
        {user.role === "ADMIN" && <Link href="/admin/users">Administration</Link>}
        <span className="spacer" />
        <span className="user-chip">
          <Link href="/account/password" title="Changer mon mot de passe">
            {user.name} · {user.role}
          </Link>
          <form action={logoutAction}>
            <button className="secondary small" type="submit">
              Déconnexion
            </button>
          </form>
        </span>
      </nav>
      <div className="container">{children}</div>
    </>
  );
}
