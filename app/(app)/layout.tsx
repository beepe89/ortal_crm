import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { logoutAction } from "./actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const canManage = ["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role);
  const canApprove = ["ADMIN", "MANAGER"].includes(user.role);

  return (
    <>
      <nav className="topnav">
        <span className="brand-name">Ortal CRM</span>
        <Link href="/dashboard">Tableau de bord</Link>
        <Link href="/opportunities">Opportunités</Link>
        <Link href="/missions">Missions</Link>
        <Link href="/profiles">Profils</Link>
        <Link href="/timesheets">Timesheets</Link>
        <span className="spacer" />
        <span className="user-chip">
          <span>
            {user.name} · {user.role}
          </span>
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
