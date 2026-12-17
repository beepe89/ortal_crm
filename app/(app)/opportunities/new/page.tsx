import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { ACCOUNT_STATUS_LABELS } from "@/lib/crm";
import { requireRole } from "@/lib/auth";
import { createOpportunityAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function NewOpportunityPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; account?: string }>;
}) {
  const { error, account } = await searchParams;
  await requireRole("ADMIN", "COMMERCIAL", "MANAGER");
  const [skills, users, accounts] = await Promise.all([
    prisma.skill.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    prisma.user.findMany({ where: { active: true, role: { in: ["ADMIN", "COMMERCIAL", "MANAGER"] } }, orderBy: { name: "asc" } }),
    prisma.account.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
      <h1>Nouvelle opportunité</h1>
      {error && <div className="error-box" role="alert">{error}</div>}
      <div className="panel">
        <form action={createOpportunityAction}>
          <div className="form-grid">
            <div className="full">
              <label htmlFor="title">Titre</label>
              <input id="title" name="title" required />
            </div>
            <div>
              <label htmlFor="accountId">Compte</label>
              <select id="accountId" name="accountId" required defaultValue={account ?? ""}>
                <option value="" disabled>Choisir un compte…</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({ACCOUNT_STATUS_LABELS[a.status]})</option>
                ))}
              </select>
              <p className="small" style={{ margin: "4px 0 0" }}>
                <Link href="/accounts/new?next=/opportunities/new">Nouveau compte</Link>
              </p>
            </div>
            <div>
              <label htmlFor="source">Source</label>
              <input id="source" name="source" placeholder="Appel d'offres, recommandation, prospection…" />
            </div>
            <div>
              <label htmlFor="stage">Étape</label>
              <select id="stage" name="stage" defaultValue="LEAD">
                <option value="LEAD">Prospect</option>
                <option value="QUALIFIED">Qualifiée</option>
                <option value="PROPOSAL">Proposition</option>
                <option value="NEGOTIATION">Négociation</option>
                <option value="WON">Gagnée</option>
                <option value="LOST">Perdue</option>
              </select>
            </div>
            <div>
              <label htmlFor="ownerId">Commercial responsable</label>
              <select id="ownerId" name="ownerId" required defaultValue={users[0]?.id}>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="estimatedAmount">Montant estimé (€)</label>
              <input id="estimatedAmount" name="estimatedAmount" type="number" step="0.01" min="0" />
            </div>
            <div>
              <label htmlFor="probability">Probabilité (%)</label>
              <input id="probability" name="probability" type="number" min="0" max="100" />
            </div>
            <div>
              <label htmlFor="expectedStart">Début prévu</label>
              <input id="expectedStart" name="expectedStart" type="date" />
            </div>
            <div>
              <label htmlFor="durationMonths">Durée (mois)</label>
              <input id="durationMonths" name="durationMonths" type="number" min="1" />
            </div>
            <div className="full">
              <label htmlFor="description">Description</label>
              <textarea id="description" name="description" />
            </div>
            <div className="full">
              <label>Compétences requises (pour le pré-matching)</label>
              {skills.length === 0 && (
                <p className="muted small">Aucune compétence définie. Ajoutez-en dans la bibliothèque de profils.</p>
              )}
              <div className="form-grid">
                {skills.map((s) => (
                  <div key={s.id} className="row">
                    <input
                      type="checkbox"
                      id={`skill-${s.id}`}
                      name={`skill-${s.id}`}
                      value="on"
                      style={{ width: "auto" }}
                    />
                    <label htmlFor={`skill-${s.id}`} style={{ margin: 0, fontWeight: 400, color: "var(--ink)" }}>
                      {s.name} <span className="muted">({s.category})</span>
                    </label>
                    <select name={`level-${s.id}`} defaultValue="3" style={{ width: "90px" }}>
                      {[1, 2, 3, 4, 5].map((l) => (
                        <option key={l} value={l}>niv. {l}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      name={`headcount-${s.id}`}
                      defaultValue="1"
                      min="1"
                      title="Nombre de profils recherchés"
                      style={{ width: "70px" }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="mt row">
            <button type="submit">Créer l&apos;opportunité</button>
            <a className="btn secondary" href="/opportunities">Annuler</a>
          </div>
        </form>
      </div>
    </>
  );
}
