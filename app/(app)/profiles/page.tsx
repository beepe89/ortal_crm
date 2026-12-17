import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ProfilesPage() {
  const user = await requireUser();
  const canManage = ["ADMIN", "MANAGER"].includes(user.role);

  const consultants = await prisma.consultant.findMany({
    include: {
      user: true,
      skills: { include: { skill: true } },
      _count: { select: { staffings: true, certifications: true } },
    },
    orderBy: { user: { name: "asc" } },
  });

  return (
    <>
      <div className="row space-between mb">
        <h1>Bibliothèque de profils</h1>
        {canManage && <Link className="btn" href="/profiles/new">+ Nouveau profil</Link>}
      </div>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Consultant</th>
              <th>Poste</th>
              <th>Seniority</th>
              <th>Localisation</th>
              <th>Compétences</th>
              <th>Staffing</th>
            </tr>
          </thead>
          <tbody>
            {consultants.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/profiles/${c.id}`}>{c.user.name}</Link>
                  {!c.active && <span className="badge LOST">inactif</span>}
                </td>
                <td>{c.title}</td>
                <td>{c.seniority}</td>
                <td>{c.location ?? "—"}</td>
                <td className="small">
                  {c.skills.length === 0
                    ? "—"
                    : c.skills.map((s) => `${s.skill.name} ${"●".repeat(s.level)}`).join(", ")}
                </td>
                <td className="small">{c._count.staffings} mission(s)</td>
              </tr>
            ))}
            {consultants.length === 0 && (
              <tr><td colSpan={6} className="muted">Aucun profil pour le moment.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
