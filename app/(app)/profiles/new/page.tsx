import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { createConsultantAction } from "./actions";
import { SKILL_LEVELS, DEFAULT_SKILL_LEVEL } from "@/lib/skill-levels";

export const dynamic = "force-dynamic";

export default async function NewProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const me = await requireRole("ADMIN", "MANAGER");
  const skills = await prisma.skill.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] });

  return (
    <>
      <header className="page-head">
        <h1>Nouveau profil consultant</h1>
        {me.role === "ADMIN" && <Link className="btn btn--secondary" href="/profiles/import">Créer depuis un CV</Link>}
      </header>
      {error && <div className="error-box" role="alert">{error}</div>}
      <div className="panel">
        <form action={createConsultantAction}>
          <div className="form-grid">
            <div>
              <label htmlFor="name">Nom complet</label>
              <input id="name" name="name" required />
            </div>
            <div>
              <label htmlFor="email">Email (identifiant de connexion)</label>
              <input id="email" name="email" type="email" required />
            </div>
            <div>
              <label htmlFor="password">Mot de passe initial</label>
              <input id="password" name="password" type="password" required minLength={10} />
            </div>
            <div>
              <label htmlFor="role">Rôle</label>
              {me.role === "ADMIN" ? (
                <select id="role" name="role" defaultValue="CONSULTANT">
                  <option value="CONSULTANT">Consultant</option>
                  <option value="MANAGER">Manager</option>
                  <option value="COMMERCIAL">Commercial</option>
                  <option value="ADMIN">Admin</option>
                </select>
              ) : (
                <input id="role" value="Consultant" disabled />
              )}
            </div>
            <div>
              <label htmlFor="title">Poste</label>
              <input id="title" name="title" required placeholder="Chef de projet SAP, expert FI…" />
            </div>
            <div>
              <label htmlFor="seniority">Seniority</label>
              <select id="seniority" name="seniority" defaultValue="CONFIRMED">
                <option value="JUNIOR">Junior</option>
                <option value="CONFIRMED">Confirmé</option>
                <option value="SENIOR">Senior</option>
                <option value="MANAGER">Manager</option>
                <option value="PARTNER">Associé</option>
              </select>
            </div>
            <div>
              <label htmlFor="location">Localisation</label>
              <input id="location" name="location" />
            </div>
            <div>
              <label htmlFor="phone">Téléphone</label>
              <input id="phone" name="phone" />
            </div>
            <div>
              <label htmlFor="targetRate">TJM de référence (€)</label>
              <input id="targetRate" name="targetRate" type="number" step="0.01" min="0.01" />
            </div>
            <div className="full">
              <label>Compétences et niveau</label>
              <div className="form-grid">
                {skills.map((s) => (
                  <div key={s.id} className="row">
                    <input type="checkbox" id={`skill-${s.id}`} name={`skill-${s.id}`} style={{ width: "auto" }} />
                    <label htmlFor={`skill-${s.id}`} style={{ margin: 0, fontWeight: 400, color: "var(--ink)" }}>
                      {s.name} <span className="muted">({s.category})</span>
                    </label>
                    <select name={`level-${s.id}`} defaultValue={String(DEFAULT_SKILL_LEVEL)} style={{ width: "110px" }}>
                      {SKILL_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              <p className="muted small">
                Les compétences SAP peuvent être créées via le seed ou ajoutées directement en base
                (table <code>Skill</code>).
              </p>
            </div>
          </div>
          <div className="mt row">
            <button type="submit">Créer le profil</button>
            <a className="btn secondary" href="/profiles">Annuler</a>
          </div>
        </form>
      </div>
    </>
  );
}
