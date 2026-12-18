import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { UNCLASSIFIED, skillCategories } from "@/lib/skill-catalog";
import { SubmitButton } from "@/components/SubmitButton";
import { addAliasAction, deleteSkillAction, mergeSkillAction, removeAliasAction, updateSkillAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function SkillCatalogPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireRole("ADMIN");
  const { saved, error } = await searchParams;
  const [skills, categories] = await Promise.all([
    prisma.skill.findMany({
      include: { aliases: { orderBy: { alias: "asc" } }, _count: { select: { consultants: true, opportunities: true } } },
      orderBy: { name: "asc" },
    }),
    skillCategories(),
  ]);
  const unclassified = skills.filter((s) => s.category === UNCLASSIFIED).length;

  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/admin/users">Administration</Link> / Catalogue des compétences</nav>
      <header className="page-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1>Catalogue des compétences</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            {skills.length} compétences · {categories.filter((c) => c !== UNCLASSIFIED).length} catégories
            {unclassified > 0 && <> · <strong>{unclassified} à classer</strong></>}. Les synonymes permettent aux imports de CV et à la veille de reconnaître une compétence écrite autrement.
          </p>
        </div>
      </header>
      {saved && <div className="banner banner--success" role="status"><span>{saved}</span></div>}
      {error && <div className="banner banner--danger" role="alert"><span>{error}</span></div>}

      <datalist id="skill-categories">
        {categories.filter((c) => c !== UNCLASSIFIED).map((c) => <option key={c} value={c} />)}
      </datalist>

      {categories.map((cat) => {
        const list = skills.filter((s) => s.category === cat);
        return (
          <section key={cat} className="card card--flush" aria-label={cat}>
            <div className="card-head" style={{ padding: "16px 20px 0" }}>
              <h2>{cat}</h2>
              <span className={cat === UNCLASSIFIED ? "chip chip--warning" : "muted"} style={{ fontSize: 12 }}>{list.length}</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Compétence</th><th>Synonymes</th><th>Utilisée par</th><th style={{ width: 120 }} /></tr>
                </thead>
                <tbody>
                  {list.map((s) => {
                    const anchor = `skill-${s.id}`;
                    const used = s._count.consultants + s._count.opportunities > 0;
                    return (
                      <tr key={s.id} id={anchor}>
                        <td><strong>{s.name}</strong></td>
                        <td>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {s.aliases.map((a) => (
                              <form key={a.id} action={removeAliasAction} style={{ display: "inline" }}>
                                <input type="hidden" name="aliasId" value={a.id} />
                                <input type="hidden" name="anchor" value={anchor} />
                                <span className="chip">
                                  {a.alias}
                                  <button type="submit" aria-label={`Retirer le synonyme ${a.alias}`} style={{ marginLeft: 6, padding: 0, minHeight: 0, height: "auto", background: "none", border: 0, boxShadow: "none", color: "inherit", fontSize: 14, lineHeight: 1, cursor: "pointer" }}>×</button>
                                </span>
                              </form>
                            ))}
                            {s.aliases.length === 0 && <span className="muted">—</span>}
                          </div>
                        </td>
                        <td className="small">
                          {used ? `${s._count.consultants} profil${s._count.consultants > 1 ? "s" : ""} · ${s._count.opportunities} opportunité${s._count.opportunities > 1 ? "s" : ""}` : <span className="muted">Aucun</span>}
                        </td>
                        <td>
                          <details>
                            <summary className="btn btn--secondary" style={{ display: "inline-flex" }}>Modifier</summary>
                            <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "12px 0", minWidth: 320 }}>
                              <form action={updateSkillAction} style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                                <input type="hidden" name="id" value={s.id} />
                                <input type="hidden" name="anchor" value={anchor} />
                                <div><label htmlFor={`name-${s.id}`}>Nom</label><input id={`name-${s.id}`} name="name" defaultValue={s.name} required /></div>
                                <div><label htmlFor={`cat-${s.id}`}>Catégorie</label><input id={`cat-${s.id}`} name="category" list="skill-categories" defaultValue={s.category === UNCLASSIFIED ? "" : s.category} placeholder="Choisis ou crée" required /></div>
                                <SubmitButton pendingLabel="…">Enregistrer</SubmitButton>
                              </form>
                              <form action={addAliasAction} style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                                <input type="hidden" name="id" value={s.id} />
                                <input type="hidden" name="anchor" value={anchor} />
                                <div><label htmlFor={`alias-${s.id}`}>Ajouter un synonyme</label><input id={`alias-${s.id}`} name="alias" placeholder="ex. SAP SD" required /></div>
                                <SubmitButton pendingLabel="…" className="btn btn--secondary">Ajouter</SubmitButton>
                              </form>
                              <form action={mergeSkillAction} style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                                <input type="hidden" name="id" value={s.id} />
                                <div>
                                  <label htmlFor={`merge-${s.id}`}>Fusionner dans</label>
                                  <select id={`merge-${s.id}`} name="targetId" required defaultValue="">
                                    <option value="" disabled>Choisis la compétence à garder</option>
                                    {skills.filter((o) => o.id !== s.id).map((o) => <option key={o.id} value={o.id}>{o.name} ({o.category})</option>)}
                                  </select>
                                </div>
                                <SubmitButton pendingLabel="…" className="btn btn--secondary">Fusionner</SubmitButton>
                              </form>
                              <p className="muted small" style={{ margin: 0 }}>La fusion reporte les profils et les opportunités sur la compétence gardée (au niveau le plus haut) et garde « {s.name} » comme synonyme.</p>
                              {!used && (
                                <form action={deleteSkillAction}>
                                  <input type="hidden" name="id" value={s.id} />
                                  <SubmitButton pendingLabel="…" className="btn btn--danger-ghost">Supprimer</SubmitButton>
                                </form>
                              )}
                            </div>
                          </details>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </>
  );
}
