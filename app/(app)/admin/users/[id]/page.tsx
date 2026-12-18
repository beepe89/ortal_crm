import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { AUDIT_LABELS } from "@/lib/audit";
import { ROLE_LABELS, ROLES, SENIORITIES, SENIORITY_LABELS, isLastActiveAdmin } from "@/lib/users";
import { EditUserForm, ResetPasswordForm } from "../forms";
import { createProfileAction, setActiveAction } from "../actions";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : "Jamais";

function describe(action: string, details: unknown): string {
  const d = (details ?? {}) as Record<string, { from?: string; to?: string } | string>;
  if (action === "user.role" && typeof d === "object") {
    const r = d as unknown as { from: keyof typeof ROLE_LABELS; to: keyof typeof ROLE_LABELS };
    return `${ROLE_LABELS[r.from] ?? r.from} → ${ROLE_LABELS[r.to] ?? r.to}`;
  }
  if (action === "user.update") {
    return Object.entries(d)
      .map(([k, v]) => (typeof v === "object" && v ? `${k} : ${v.from} → ${v.to}` : k))
      .join(", ");
  }
  return "";
}

export default async function AdminUserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const me = await requireRole("ADMIN");
  const { id } = await params;
  const { error } = await searchParams;

  const user = await prisma.user.findUnique({
    where: { id },
    include: {
      consultant: { include: { _count: { select: { staffings: true, activityReports: true } } } },
      _count: { select: { ownedOpportunities: true, managedMissions: true } },
    },
  });
  if (!user) notFound();

  const [log, lastAdmin] = await Promise.all([
    prisma.auditLog.findMany({
      where: { targetType: "User", targetId: id },
      include: { actor: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    user.role === "ADMIN" ? isLastActiveAdmin(id) : Promise.resolve(false),
  ]);

  const isSelf = me.id === user.id;
  const cannotDeactivate = isSelf
    ? "Tu ne peux pas désactiver ton propre compte."
    : lastAdmin
      ? "Dernier administrateur actif : nomme-en un autre avant de le désactiver."
      : null;

  return (
    <>
      <p className="small"><Link href="/admin/users">← Comptes utilisateurs</Link></p>
      <div className="row mb">
        <h1 style={{ margin: 0 }}>{user.name}</h1>
        {user.active ? <span className="badge ACTIVE_USER">Actif</span> : <span className="badge INACTIVE">Désactivé</span>}
        <span className="badge">{ROLE_LABELS[user.role]}</span>
      </div>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}

      <div className="card">
        <h2>Identité et droits</h2>
        <EditUserForm
          user={{ id: user.id, name: user.name, email: user.email, role: user.role }}
          roles={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
        />
        <p className="muted small mt">
          Créé le {fmt(user.createdAt)} · Dernière connexion : {fmt(user.lastLoginAt)}
          {user.mustChangePassword && " · Mot de passe temporaire, à changer à la prochaine connexion"}
        </p>
      </div>

      <div className="card">
        <h2>Profil consultant</h2>
        {user.consultant ? (
          <p>
            <Link href={`/profiles/${user.consultant.id}`}>{user.consultant.title}</Link>
            <span className="muted small">
              {" "}· {user.consultant._count.staffings} staffing(s), {user.consultant._count.activityReports} compte(s) rendu(s) d&apos;activité
              {!user.consultant.active && " · profil inactif"}
            </span>
          </p>
        ) : (
          <form action={createProfileAction}>
            <p className="muted small">Ce compte n&apos;a pas de profil consultant : il ne peut être ni staffé ni saisir de temps.</p>
            <input type="hidden" name="userId" value={user.id} />
            <div className="form-grid">
              <div>
                <label htmlFor="title">Poste</label>
                <input id="title" name="title" required />
              </div>
              <div>
                <label htmlFor="seniority">Séniorité</label>
                <select id="seniority" name="seniority" defaultValue="CONFIRMED">
                  {SENIORITIES.map((s) => <option key={s} value={s}>{SENIORITY_LABELS[s]}</option>)}
                </select>
              </div>
            </div>
            <div className="mt"><button type="submit" className="secondary">Créer le profil consultant</button></div>
          </form>
        )}
        {(user._count.ownedOpportunities > 0 || user._count.managedMissions > 0) && (
          <p className="muted small mt">
            Responsable de {user._count.ownedOpportunities} opportunité(s) et manager de {user._count.managedMissions} mission(s).
          </p>
        )}
      </div>

      <div className="card">
        <h2>Mot de passe</h2>
        <ResetPasswordForm
          userId={user.id}
          disabled={
            isSelf ? "Pour ton propre compte, utilise « Changer mon mot de passe » (ton nom en bas de la barre latérale)." : !user.active ? "Réactive le compte pour réinitialiser son mot de passe." : undefined
          }
        />
      </div>

      <div className="card">
        <h2>{user.active ? "Désactiver le compte" : "Réactiver le compte"}</h2>
        {user.active ? (
          cannotDeactivate ? (
            <p className="muted small">{cannotDeactivate}</p>
          ) : (
            <form action={setActiveAction}>
              <input type="hidden" name="userId" value={user.id} />
              <input type="hidden" name="active" value="false" />
              <p className="muted small">
                La personne ne pourra plus se connecter et ses sessions en cours sont fermées. Son profil consultant
                n&apos;est plus proposé au staffing. Tout l&apos;historique est conservé.
              </p>
              <button type="submit" className="danger">Désactiver le compte</button>
            </form>
          )
        ) : (
          <form action={setActiveAction}>
            <input type="hidden" name="userId" value={user.id} />
            <input type="hidden" name="active" value="true" />
            <button type="submit">Réactiver le compte</button>
          </form>
        )}
      </div>

      <div className="card">
        <h2>Historique</h2>
        {log.length === 0 ? (
          <p className="muted small">Aucune action enregistrée sur ce compte.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Date</th><th>Action</th><th>Détail</th><th>Par</th></tr></thead>
            <tbody>
              {log.map((l) => (
                <tr key={l.id}>
                  <td className="small">{fmt(l.createdAt)}</td>
                  <td>{AUDIT_LABELS[l.action] ?? l.action}</td>
                  <td className="small">{describe(l.action, l.details)}</td>
                  <td className="small">{l.actor?.name ?? "Système"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
