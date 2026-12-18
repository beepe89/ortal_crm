import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { SubmitButton } from "@/components/SubmitButton";
import { addDoNotContactAction, removeDoNotContactAction } from "../../leads/actions";

export const dynamic = "force-dynamic";

export default async function DoNotContactPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const rows = await prisma.doNotContact.findMany({ orderBy: { createdAt: "desc" } });
  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/admin/users">Administration</Link> / Liste d&apos;opposition</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Liste d&apos;opposition</h1>
          <p className="page-sub" style={{ margin: 0 }}>Personnes et entreprises qui ne veulent pas être démarchées. Vérifiée avant chaque brouillon de message : aucun brouillon n&apos;est rédigé pour une entrée de cette liste.</p>
        </div>
      </header>
      {sp.error && <div className="banner banner--danger" role="alert"><span>{sp.error}</span></div>}
      {sp.saved && <div className="banner banner--success" role="status"><span>Liste mise à jour.</span></div>}
      <section className="card" aria-label="Ajouter">
        <form action={addDoNotContactAction} className="radar-filters">
          <div><label htmlFor="dnc-email">E-mail</label><input id="dnc-email" name="email" type="email" placeholder="prenom.nom@exemple.fr" /></div>
          <div><label htmlFor="dnc-domain">ou domaine</label><input id="dnc-domain" name="domain" placeholder="exemple.fr" /></div>
          <div><label htmlFor="dnc-siren">ou SIREN</label><input id="dnc-siren" name="siren" placeholder="9 chiffres" /></div>
          <div><label htmlFor="dnc-reason">Motif</label><input id="dnc-reason" name="reason" placeholder="Demande d'opposition du…" /></div>
          <SubmitButton pendingLabel="…">Ajouter</SubmitButton>
        </form>
      </section>
      <section className="card card--flush" aria-label="Entrées">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>E-mail, domaine ou SIREN</th><th>Motif</th><th>Depuis</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{[r.email, r.domain && `@${r.domain}`, r.siren && `SIREN ${r.siren}`].filter(Boolean).join(" · ")}</td>
                  <td className="small">{r.reason}</td>
                  <td className="small">{r.createdAt.toLocaleDateString("fr-FR")}</td>
                  <td className="r"><form action={removeDoNotContactAction}><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn btn--danger-ghost btn--sm" pendingLabel="…">Retirer</SubmitButton></form></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={4} className="muted">Liste vide.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
