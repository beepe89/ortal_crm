import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { ACCOUNT_STATUS_LABELS, CONTACT_ROLE_LABELS, STAGE_LABELS, contactName, fmtDate } from "@/lib/crm";
import { addContactAction, updateAccountAction } from "../actions";
import { AccountFields } from "../AccountFields";
import { loadAccountRadar } from "@/lib/radar/view";
import { RadarTab } from "./RadarTab";

export const dynamic = "force-dynamic";

const MISSION_LABELS: Record<string, string> = {
  DRAFT: "Brouillon", OPEN: "Ouverte", ACTIVE: "Active", ON_HOLD: "En pause", CLOSED: "Clôturée",
};

export default async function AccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; tab?: string }>;
}) {
  const user = await requireStaff();
  const { id } = await params;
  const { error, tab } = await searchParams;
  const canRadar = ["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role);
  const canEdit = ["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role);

  const account = await prisma.account.findUnique({
    where: { id },
    include: {
      owner: { select: { name: true } },
      contacts: {
        orderBy: [{ active: "desc" }, { lastName: "asc" }],
        include: {
          opportunities: { select: { role: true } },
          missions: { select: { role: true } },
        },
      },
      opportunities: { orderBy: { createdAt: "desc" }, include: { owner: { select: { name: true } } } },
      missions: { orderBy: { startDate: "desc" } },
    },
  });
  if (!account) notFound();

  const owners = canEdit
    ? await prisma.user.findMany({
        where: { OR: [{ active: true, role: { in: ["ADMIN", "COMMERCIAL", "MANAGER"] } }, { id: account.ownerId ?? "" }] },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];

  return (
    <>
      <p className="small"><Link href="/accounts">← Comptes</Link></p>
      <div className="row mb">
        <h1 style={{ margin: 0 }}>{account.name}</h1>
        <span className={`badge ACC_${account.status}`}>{ACCOUNT_STATUS_LABELS[account.status]}</span>
      </div>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}
      {canRadar && (
        <nav className="segmented mb" aria-label="Vues du compte" style={{ alignSelf: "flex-start" }}>
          <Link href={`/accounts/${account.id}`} aria-current={tab !== "radar" ? "true" : undefined}>Fiche</Link>
          <Link href={`/accounts/${account.id}?tab=radar`} aria-current={tab === "radar" ? "true" : undefined}>Radar SAP{account.heat !== null ? ` · ${account.heat}` : ""}</Link>
        </nav>
      )}
      {canRadar && tab === "radar" ? <RadarTab accountId={account.id} d={(await loadAccountRadar(account.id, user.id))!} canLead={user.role === "ADMIN" || user.role === "COMMERCIAL"} files={await prisma.leadFile.findMany({ where: { accountId: account.id }, select: { id: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 5 })} /> : <>

      <div className="card">
        <div className="form-grid">
          <div><span className="muted small">Secteur</span><br />{account.sector ?? "—"}</div>
          <div><span className="muted small">Ville</span><br />{account.city ?? "—"}</div>
          <div><span className="muted small">SIREN</span><br />{account.siren ?? "—"}</div>
          <div><span className="muted small">Responsable</span><br />{account.owner?.name ?? "—"}</div>
          <div><span className="muted small">Site web</span><br />{account.website ?? "—"}</div>
          {account.notes && <div className="full"><span className="muted small">Notes</span><br />{account.notes}</div>}
        </div>
        {canEdit && (
          <details className="edit mt">
            <summary>Modifier le compte</summary>
            <form action={updateAccountAction} className="mt">
              <input type="hidden" name="accountId" value={account.id} />
              <AccountFields a={account} owners={owners} />
              <div className="mt"><button type="submit">Enregistrer</button></div>
            </form>
          </details>
        )}
      </div>

      <div className="card">
        <h2>Contacts</h2>
        <table className="table">
          <thead><tr><th>Nom</th><th>Fonction</th><th>Coordonnées</th><th>Rôles tenus</th></tr></thead>
          <tbody>
            {account.contacts.map((c) => {
              const roles = [...new Set([...c.opportunities, ...c.missions].map((l) => CONTACT_ROLE_LABELS[l.role]))];
              return (
                <tr key={c.id} style={c.active ? undefined : { opacity: 0.55 }}>
                  <td>
                    <Link href={`/contacts/${c.id}`}>{contactName(c)}</Link>
                    {!c.active && <div className="muted small">A quitté l&apos;entreprise</div>}
                  </td>
                  <td className="small">{c.jobTitle ?? "—"}</td>
                  <td className="small">{[c.email, c.phone].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="small">{roles.join(", ") || "—"}</td>
                </tr>
              );
            })}
            {account.contacts.length === 0 && <tr><td colSpan={4} className="muted">Aucun contact.</td></tr>}
          </tbody>
        </table>
        {canEdit && (
          <details className="edit mt">
            <summary>Ajouter un contact</summary>
            <form action={addContactAction} className="mt">
              <input type="hidden" name="accountId" value={account.id} />
              <div className="form-grid">
                <div><label htmlFor="firstName">Prénom</label><input id="firstName" name="firstName" /></div>
                <div><label htmlFor="lastName">Nom</label><input id="lastName" name="lastName" required /></div>
                <div><label htmlFor="jobTitle">Fonction</label><input id="jobTitle" name="jobTitle" placeholder="DSI, responsable achats…" /></div>
                <div><label htmlFor="email">Email</label><input id="email" name="email" type="email" /></div>
                <div><label htmlFor="phone">Téléphone</label><input id="phone" name="phone" /></div>
              </div>
              <div className="mt"><button type="submit">Ajouter le contact</button></div>
            </form>
          </details>
        )}
      </div>

      <div className="card">
        <div className="row space-between">
          <h2 style={{ margin: 0 }}>Opportunités</h2>
          {["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role) && (
            <Link className="btn small" href={`/opportunities/new?account=${account.id}`}>Nouvelle opportunité</Link>
          )}
        </div>
        <table className="mt">
          <thead><tr><th>Opportunité</th><th>Étape</th><th>Montant</th><th>Commercial</th></tr></thead>
          <tbody>
            {account.opportunities.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/opportunities/${o.id}`}>{o.title}</Link></td>
                <td><span className={`badge ${o.stage}`}>{STAGE_LABELS[o.stage]}</span></td>
                <td>{o.estimatedAmount ? `${Number(o.estimatedAmount).toLocaleString("fr-FR")} €` : "—"}</td>
                <td className="small">{o.owner.name}</td>
              </tr>
            ))}
            {account.opportunities.length === 0 && <tr><td colSpan={4} className="muted">Aucune opportunité.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Missions</h2>
        <table className="table">
          <thead><tr><th>Mission</th><th>Statut</th><th>Période</th></tr></thead>
          <tbody>
            {account.missions.map((m) => (
              <tr key={m.id}>
                <td><Link href={`/missions/${m.id}`}>{m.title}</Link></td>
                <td><span className={`badge ${m.status}`}>{MISSION_LABELS[m.status]}</span></td>
                <td className="small">{fmtDate(m.startDate)} → {m.endDate ? fmtDate(m.endDate) : "…"}</td>
              </tr>
            ))}
            {account.missions.length === 0 && <tr><td colSpan={3} className="muted">Aucune mission.</td></tr>}
          </tbody>
        </table>
      </div>
      </>}
    </>
  );
}
