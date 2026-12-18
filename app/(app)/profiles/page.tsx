import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { SENIORITY_LABELS } from "@/lib/users";
import { COMPLIANCE_LABELS, supplierCompliance } from "@/lib/compliance";
import { canImportCv } from "@/lib/profile-access";
import { skillLevelLabel } from "@/lib/skill-levels";

export const dynamic = "force-dynamic";

const FILTERS = [
  { id: "", label: "Tous" },
  { id: "FREELANCE", label: "Freelances" },
  { id: "EMPLOYEE", label: "Salariés" },
] as const;
const DOT = { none: null, ok: "success", warning: "warning", blocking: "danger" } as const;

export default async function ProfilesPage({ searchParams }: { searchParams: Promise<{ contract?: string }> }) {
  const user = await requireUser();
  // F3 confidentiality: a consultant only opens their own profile
  if (user.role === "CONSULTANT") {
    const own = await prisma.consultant.findUnique({ where: { userId: user.id }, select: { id: true } });
    redirect(own ? `/profiles/${own.id}` : "/dashboard");
  }
  const { contract = "" } = await searchParams;
  const canManage = ["ADMIN", "MANAGER"].includes(user.role);
  const where: Prisma.ConsultantWhereInput = contract === "FREELANCE" || contract === "EMPLOYEE" ? { contractType: contract } : {};

  const [consultants, counts] = await Promise.all([
    prisma.consultant.findMany({
      where,
      include: {
        user: { select: { name: true } },
        sponsorUser: { select: { name: true } },
        skills: { include: { skill: true }, orderBy: { level: "desc" } },
        supplier: { include: { documents: { select: { type: true, expiresAt: true } } } },
        _count: { select: { staffings: true } },
      },
      orderBy: { user: { name: "asc" } },
    }),
    prisma.consultant.groupBy({ by: ["contractType"], _count: true }),
  ]);
  const count = (id: string) => (id ? counts.find((c) => c.contractType === id)?._count ?? 0 : counts.reduce((s, c) => s + c._count, 0));
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  return (
    <>
      <header className="page-head">
        <h1>Bibliothèque de profils</h1>
        <div className="row">
          {canImportCv(user, null) && <Link className="btn btn--secondary" href="/profiles/import">Créer depuis un CV</Link>}
          {canManage && <Link className="btn" href="/profiles/new">Nouveau profil</Link>}
        </div>
      </header>
      <nav className="segmented" aria-label="Filtrer par type de contrat" style={{ alignSelf: "flex-start" }}>
        {FILTERS.map((f) => (
          <Link key={f.id} href={f.id ? `/profiles?contract=${f.id}` : "/profiles"} aria-current={f.id === contract ? "true" : undefined}>
            {f.label} <span className="num">{count(f.id)}</span>
          </Link>
        ))}
      </nav>
      <section className="card card--flush">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Consultant</th><th>Contrat</th><th>Poste</th><th>Séniorité</th><th>Localisation</th><th>Parrain</th><th>Compétences principales</th><th className="r">Missions</th></tr>
            </thead>
            <tbody>
              {consultants.map((c) => {
                const state = c.contractType === "FREELANCE" ? supplierCompliance(c.supplier?.documents ?? [], today) : null;
                return (
                  <tr key={c.id}>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        {state && DOT[state] && <span className={`status-dot status-dot--${DOT[state]}`} title={COMPLIANCE_LABELS[state]} aria-label={COMPLIANCE_LABELS[state]} />}
                        <Link href={`/profiles/${c.id}`}><strong>{c.user.name}</strong></Link>
                        {!c.active && <span className="chip chip--danger">Inactif</span>}
                      </span>
                    </td>
                    <td><span className="chip chip--accent">{c.contractType === "FREELANCE" ? "Freelance" : "Salarié"}</span></td>
                    <td>{c.title}</td>
                    <td>{SENIORITY_LABELS[c.seniority]}</td>
                    <td>{c.location ?? "—"}</td>
                    <td>{c.sponsorUser?.name ?? <span className="muted">—</span>}</td>
                    <td className="small">{c.skills.slice(0, 3).map((s) => `${s.skill.name} (${skillLevelLabel(s.level)})`).join(", ") || "—"}</td>
                    <td className="r">{c._count.staffings}</td>
                  </tr>
                );
              })}
              {consultants.length === 0 && <tr><td colSpan={8} className="muted">Aucun profil pour ce filtre.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
