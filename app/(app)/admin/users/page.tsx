import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { ROLE_LABELS, ROLES, isRole } from "@/lib/users";
import { THEMES, appDefaultTheme } from "@/lib/theme";
import { setDefaultThemeAction } from "@/app/theme-actions";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : "Jamais";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; role?: string; status?: string }>;
}) {
  await requireRole("ADMIN");
  const { q = "", role = "", status = "active" } = await searchParams;

  const where: Prisma.UserWhereInput = {};
  if (q.trim()) {
    where.OR = [
      { name: { contains: q.trim(), mode: "insensitive" } },
      { email: { contains: q.trim(), mode: "insensitive" } },
    ];
  }
  if (isRole(role)) where.role = role;
  if (status === "active") where.active = true;
  if (status === "inactive") where.active = false;

  const [users, counts] = await Promise.all([
    prisma.user.findMany({
      where,
      include: { consultant: { select: { id: true, title: true } } },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    }),
    prisma.user.groupBy({ by: ["active"], _count: true }),
  ]);
  const defaultTheme = await appDefaultTheme();
  const nActive = counts.find((c) => c.active)?._count ?? 0;
  const nInactive = counts.find((c) => !c.active)?._count ?? 0;

  return (
    <>
      <div className="page-head">
        <h1 style={{ margin: 0 }}>Comptes utilisateurs</h1>
        <div className="row">
          <Link className="btn secondary" href="/admin/skills">Catalogue des compétences</Link>
          <Link className="btn secondary" href="/admin/do-not-contact">Liste d&apos;opposition</Link>
          <Link className="btn secondary" href="/admin/jobs">Tâches planifiées</Link>
          <Link className="btn" href="/admin/users/new">Nouveau compte</Link>
        </div>
      </div>
      <p className="muted small mb">
        {nActive} compte{nActive > 1 ? "s" : ""} actif{nActive > 1 ? "s" : ""}, {nInactive} désactivé
        {nInactive > 1 ? "s" : ""}. Un compte n&apos;est jamais supprimé : il est désactivé, ce qui conserve son
        historique (comptes rendus d&apos;activité, staffings, opportunités).
      </p>

      <div className="card" aria-label="Thème par défaut" style={{ flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span><strong>Thème par défaut</strong> <span className="muted small">(pour les comptes qui n&apos;ont pas choisi ; chacun change le sien depuis la barre latérale)</span></span>
        <form action={setDefaultThemeAction} style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select name="theme" defaultValue={defaultTheme} aria-label="Thème par défaut">
            {THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <button type="submit" className="secondary">Enregistrer</button>
        </form>
      </div>

      <div className="card">
        <form className="filters" method="get">
          <div>
            <label htmlFor="q">Recherche</label>
            <input id="q" name="q" defaultValue={q} placeholder="Nom ou email" />
          </div>
          <div>
            <label htmlFor="role">Rôle</label>
            <select id="role" name="role" defaultValue={role}>
              <option value="">Tous</option>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="status">Statut</label>
            <select id="status" name="status" defaultValue={status}>
              <option value="active">Actifs</option>
              <option value="inactive">Désactivés</option>
              <option value="all">Tous</option>
            </select>
          </div>
          <button type="submit" className="secondary">Filtrer</button>
        </form>
      </div>

      <div className="card">
        <table className="table">
          <thead>
            <tr><th>Nom</th><th>Rôle</th><th>Profil consultant</th><th>Statut</th><th>Dernière connexion</th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link href={`/admin/users/${u.id}`}><strong>{u.name}</strong></Link>
                  <div className="muted small">{u.email}</div>
                </td>
                <td>{ROLE_LABELS[u.role]}</td>
                <td className="small">
                  {u.consultant ? <Link href={`/profiles/${u.consultant.id}`}>{u.consultant.title}</Link> : <span className="muted">—</span>}
                </td>
                <td>
                  {u.active ? <span className="badge ACTIVE_USER">Actif</span> : <span className="badge INACTIVE">Désactivé</span>}
                  {u.mustChangePassword && u.active && <div className="muted small">Mot de passe à changer</div>}
                </td>
                <td className="small">{fmt(u.lastLoginAt)}</td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr><td colSpan={5} className="muted">Aucun compte ne correspond à ces filtres.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
