import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ProfileDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  const { id } = await params;

  const consultant = await prisma.consultant.findUnique({
    where: { id },
    include: {
      user: true,
      skills: { include: { skill: true }, orderBy: [{ skill: { category: "asc" } }, { skill: { name: "asc" } }] },
      certifications: { orderBy: { obtainedAt: "desc" } },
      experiences: { orderBy: { startDate: "desc" } },
      staffings: {
        include: { mission: true },
        orderBy: { startDate: "desc" },
      },
    },
  });
  if (!consultant) notFound();

  return (
    <>
      <h1>{consultant.user.name}</h1>
      <div className="panel">
        <h2>Profil</h2>
        <div className="form-grid">
          <div><span className="muted small">Poste</span><br />{consultant.title}</div>
          <div><span className="muted small">Seniority</span><br />{consultant.seniority}</div>
          <div><span className="muted small">Email</span><br />{consultant.user.email}</div>
          <div><span className="muted small">Localisation</span><br />{consultant.location ?? "—"}</div>
          <div><span className="muted small">Téléphone</span><br />{consultant.phone ?? "—"}</div>
          <div>
            <span className="muted small">TJM</span><br />
            {consultant.dailyRate ? `${Number(consultant.dailyRate).toLocaleString("fr-FR")} €` : "—"}
          </div>
        </div>
      </div>

      <div className="panel">
        <h2>Compétences</h2>
        {consultant.skills.length === 0 ? (
          <p className="muted">Aucune compétence renseignée.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Compétence</th><th>Catégorie</th><th>Niveau</th></tr>
            </thead>
            <tbody>
              {consultant.skills.map((s) => (
                <tr key={s.skillId}>
                  <td>{s.skill.name}</td>
                  <td>{s.skill.category}</td>
                  <td>
                    <span aria-label={`niveau ${s.level} sur 5`}>
                      {"●".repeat(s.level)}
                      <span className="muted">{"○".repeat(5 - s.level)}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Certifications</h2>
        {consultant.certifications.length === 0 ? (
          <p className="muted">Aucune certification.</p>
        ) : (
          <ul>
            {consultant.certifications.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>
                {c.issuer && <span className="muted"> — {c.issuer}</span>}
                {c.obtainedAt && (
                  <span className="muted"> ({new Date(c.obtainedAt).toLocaleDateString("fr-FR")})</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="panel">
        <h2>Expériences</h2>
        {consultant.experiences.length === 0 ? (
          <p className="muted">Aucune expérience renseignée.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Projet</th><th>Client</th><th>Période</th><th>Description</th></tr>
            </thead>
            <tbody>
              {consultant.experiences.map((e) => (
                <tr key={e.id}>
                  <td>{e.title}</td>
                  <td>{e.client}</td>
                  <td className="small">
                    {new Date(e.startDate).toLocaleDateString("fr-FR")}
                    {e.endDate ? ` → ${new Date(e.endDate).toLocaleDateString("fr-FR")}` : " → en cours"}
                  </td>
                  <td className="small">{e.description ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Historique de staffing</h2>
        {consultant.staffings.length === 0 ? (
          <p className="muted">Aucune mission.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Mission</th><th>Rôle</th><th>Allocation</th><th>Période</th></tr>
            </thead>
            <tbody>
              {consultant.staffings.map((s) => (
                <tr key={s.id}>
                  <td><a href={`/missions/${s.missionId}`}>{s.mission.title}</a></td>
                  <td>{s.role}</td>
                  <td>{s.allocation} %</td>
                  <td className="small">
                    {new Date(s.startDate).toLocaleDateString("fr-FR")}
                    {s.endDate ? ` → ${new Date(s.endDate).toLocaleDateString("fr-FR")}` : " → …"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
