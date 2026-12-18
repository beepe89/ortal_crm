import Link from "next/link";
import type { ContactRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { CONTACT_ROLES, CONTACT_ROLE_LABELS, contactName } from "@/lib/crm";
import { linkContactAction, unlinkContactAction } from "./actions";

type LinkRow = {
  role: ContactRole;
  contact: { id: string; firstName: string; lastName: string; jobTitle: string | null; email: string | null; phone: string | null; active: boolean };
};

/** Bloc « Contacts » d'une opportunité ou d'une mission : contacts du compte et leur rôle. */
export async function ContactLinks({
  kind,
  entityId,
  account,
  links,
  canEdit,
}: {
  kind: "opportunity" | "mission";
  entityId: string;
  account: { id: string; name: string };
  links: LinkRow[];
  canEdit: boolean;
}) {
  const linked = new Set(links.map((l) => l.contact.id));
  const candidates = canEdit
    ? (await prisma.contact.findMany({ where: { accountId: account.id, active: true }, orderBy: { lastName: "asc" } })).filter(
        (c) => !linked.has(c.id),
      )
    : [];

  return (
    <div className="card">
      <h2>Contacts chez {account.name}</h2>
      <table className="table">
        <thead><tr><th>Contact</th><th>Rôle</th><th>Coordonnées</th>{canEdit && <th></th>}</tr></thead>
        <tbody>
          {links.map((l) => (
            <tr key={l.contact.id}>
              <td>
                <Link href={`/contacts/${l.contact.id}`}>{contactName(l.contact)}</Link>
                {l.contact.jobTitle && <div className="muted small">{l.contact.jobTitle}</div>}
                {!l.contact.active && <div className="muted small">A quitté l&apos;entreprise</div>}
              </td>
              <td>{CONTACT_ROLE_LABELS[l.role]}</td>
              <td className="small">{[l.contact.email, l.contact.phone].filter(Boolean).join(" · ") || "—"}</td>
              {canEdit && (
                <td>
                  <form action={unlinkContactAction}>
                    <input type="hidden" name="kind" value={kind} />
                    <input type="hidden" name="entityId" value={entityId} />
                    <input type="hidden" name="contactId" value={l.contact.id} />
                    <button className="secondary small" type="submit">Retirer</button>
                  </form>
                </td>
              )}
            </tr>
          ))}
          {links.length === 0 && <tr><td colSpan={canEdit ? 4 : 3} className="muted">Aucun contact associé.</td></tr>}
        </tbody>
      </table>
      {canEdit &&
        (candidates.length > 0 ? (
          <form action={linkContactAction} className="mt row">
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="entityId" value={entityId} />
            <select name="contactId" aria-label="Contact" required style={{ width: "auto" }} defaultValue="">
              <option value="" disabled>Contact…</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>{contactName(c)}{c.jobTitle ? ` (${c.jobTitle})` : ""}</option>
              ))}
            </select>
            <select name="role" aria-label="Rôle" required style={{ width: "auto" }} defaultValue="">
              <option value="" disabled>Rôle…</option>
              {CONTACT_ROLES.map((r) => <option key={r} value={r}>{CONTACT_ROLE_LABELS[r]}</option>)}
            </select>
            <button type="submit" className="secondary">Associer</button>
          </form>
        ) : (
          <p className="muted small mt">
            Tous les contacts actifs du compte sont associés. <Link href={`/accounts/${account.id}`}>Ajouter un contact au compte</Link>
          </p>
        ))}
    </div>
  );
}
