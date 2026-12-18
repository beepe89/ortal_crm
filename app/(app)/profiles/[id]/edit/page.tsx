import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { ROLE_LABELS, ROLES, SENIORITIES, SENIORITY_LABELS } from "@/lib/users";
import { updateProfileAction } from "../actions";
import { SKILL_LEVELS, DEFAULT_SKILL_LEVEL } from "@/lib/skill-levels";

export const dynamic = "force-dynamic";

export default async function EditProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const me = await requireRole("ADMIN", "MANAGER");
  const { id } = await params;
  const { error } = await searchParams;
  const [c, skills, staff] = await Promise.all([
    prisma.consultant.findUnique({ where: { id }, include: { user: { select: { id: true, name: true, email: true } }, skills: true } }),
    prisma.skill.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    prisma.user.findMany({ where: { active: true }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
  ]);
  if (!c) notFound();
  const level = new Map(c.skills.map((s) => [s.skillId, s.level]));

  return (
    <>
      <p className="small" style={{ margin: 0 }}><Link href={`/profiles/${c.id}`}>← {c.user.name}</Link></p>
      <h1>Modifier le profil</h1>
      {error && <div className="error-box" role="alert">{error}</div>}
      <div className="panel">
        <form action={updateProfileAction}>
          <input type="hidden" name="consultantId" value={c.id} />
          <p className="muted small" style={{ margin: 0 }}>
            {c.user.name} · {c.user.email}
            {me.role === "ADMIN" && <> · <Link href={`/admin/users/${c.user.id}`}>modifier le nom, l&apos;email ou le rôle</Link></>}
          </p>
          <div className="form-grid">
            <div>
              <label htmlFor="title">Poste</label>
              <input id="title" name="title" required defaultValue={c.title} />
            </div>
            <div>
              <label htmlFor="seniority">Séniorité</label>
              <select id="seniority" name="seniority" defaultValue={c.seniority}>
                {SENIORITIES.map((s) => <option key={s} value={s}>{SENIORITY_LABELS[s]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="location">Localisation</label>
              <input id="location" name="location" defaultValue={c.location ?? ""} />
            </div>
            <div>
              <label htmlFor="sponsorUserId">Parrain Ortal</label>
              <select id="sponsorUserId" name="sponsorUserId" defaultValue={c.sponsorUserId ?? ""}>
                <option value="">Aucun</option>
                {ROLES.map((r) => {
                  const list = staff.filter((u) => u.role === r && u.id !== c.userId);
                  return list.length ? (
                    <optgroup key={r} label={ROLE_LABELS[r]}>
                      {list.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </optgroup>
                  ) : null;
                })}
              </select>
            </div>
            <div>
              <label htmlFor="phone">Téléphone</label>
              <input id="phone" name="phone" defaultValue={c.phone ?? ""} />
            </div>
            <div>
              <label htmlFor="targetRate">TJM de référence (€)</label>
              <input id="targetRate" name="targetRate" type="number" step="0.01" min="0.01" defaultValue={c.targetRate === null ? "" : Number(c.targetRate)} />
              <span className="muted small">Pré-remplit le taux consultant d&apos;un nouveau staffing.</span>
            </div>
            {me.role === "ADMIN" && c.contractType === "EMPLOYEE" && (
              <div>
                <label htmlFor="dailyCost">Coût journalier chargé (€)</label>
                <input id="dailyCost" name="dailyCost" type="number" step="0.01" min="0.01" defaultValue={c.dailyCost === null ? "" : Number(c.dailyCost)} />
                <span className="muted small">Salarié : coût complet par jour, visible de l&apos;admin seulement. Aucun salaire n&apos;est stocké.</span>
              </div>
            )}
            <div className="full">
              <label>Compétences et niveau</label>
              <div className="form-grid">
                {skills.map((s) => (
                  <div key={s.id} className="row">
                    <input type="checkbox" id={`skill-${s.id}`} name={`skill-${s.id}`} value="on" defaultChecked={level.has(s.id)} />
                    <label htmlFor={`skill-${s.id}`} style={{ margin: 0, fontWeight: 400, color: "var(--ink)", flex: 1 }}>
                      {s.name} <span className="muted">({s.category})</span>
                    </label>
                    <select name={`level-${s.id}`} aria-label={`Niveau ${s.name}`} defaultValue={String(level.get(s.id) ?? DEFAULT_SKILL_LEVEL)} style={{ width: 110 }}>
                      {SKILL_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="mt row">
            <button type="submit">Enregistrer</button>
            <Link className="btn secondary" href={`/profiles/${c.id}`}>Annuler</Link>
          </div>
        </form>
      </div>
    </>
  );
}
