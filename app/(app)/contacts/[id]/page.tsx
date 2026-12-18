import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { CONTACT_ROLE_LABELS, contactName } from "@/lib/crm";
import { updateContactAction } from "../../accounts/actions";

export const dynamic = "force-dynamic";

export default async function ContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const user = await requireStaff();
  const { id } = await params;
  const { error, saved } = await searchParams;
  const canEdit = ["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role);

  const c = await prisma.contact.findUnique({
    where: { id },
    include: {
      account: true,
      opportunities: { include: { opportunity: { select: { id: true, title: true } } } },
      missions: { include: { mission: { select: { id: true, title: true } } } },
    },
  });
  if (!c) notFound();

  return (
    <>
      <p className="small"><Link href={`/accounts/${c.account.id}`}>← {c.account.name}</Link></p>
      <h1>{contactName(c)}</h1>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}
      {saved && <div className="banner banner--success" role="status">Contact enregistré.</div>}

      <div className="card">
        <h2>Implication</h2>
        <ul>
          {c.opportunities.map((l) => (
            <li key={l.opportunityId}>
              Opportunité <Link href={`/opportunities/${l.opportunity.id}`}>{l.opportunity.title}</Link> — {CONTACT_ROLE_LABELS[l.role]}
            </li>
          ))}
          {c.missions.map((l) => (
            <li key={l.missionId}>
              Mission <Link href={`/missions/${l.mission.id}`}>{l.mission.title}</Link> — {CONTACT_ROLE_LABELS[l.role]}
            </li>
          ))}
        </ul>
        {c.opportunities.length + c.missions.length === 0 && <p className="muted">Lié à aucune opportunité ni mission.</p>}
      </div>

      <div className="card">
        <h2>Fiche</h2>
        <form action={updateContactAction}>
          <input type="hidden" name="contactId" value={c.id} />
          <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="form-grid">
              <div><label htmlFor="firstName">Prénom</label><input id="firstName" name="firstName" defaultValue={c.firstName} /></div>
              <div><label htmlFor="lastName">Nom</label><input id="lastName" name="lastName" defaultValue={c.lastName} required /></div>
              <div><label htmlFor="jobTitle">Fonction</label><input id="jobTitle" name="jobTitle" defaultValue={c.jobTitle ?? ""} /></div>
              <div><label htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={c.email ?? ""} /></div>
              <div><label htmlFor="phone">Téléphone</label><input id="phone" name="phone" defaultValue={c.phone ?? ""} /></div>
              <div className="full"><label htmlFor="notes">Notes</label><textarea id="notes" name="notes" defaultValue={c.notes ?? ""} /></div>
            </div>
            <label className="row" style={{ fontWeight: 400, color: "inherit", marginTop: 14 }}>
              <input type="checkbox" name="active" defaultChecked={c.active} style={{ width: "auto" }} />
              Toujours dans l&apos;entreprise (décocher s&apos;il est parti : il reste dans l&apos;historique)
            </label>
            {canEdit && <div className="mt"><button type="submit">Enregistrer</button></div>}
          </fieldset>
        </form>
      </div>
    </>
  );
}
