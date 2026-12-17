import Link from "next/link";
import { notFound } from "next/navigation";
import { incentivesEnabled } from "@/lib/features";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { SPONSORSHIP_LABELS, SPONSORSHIP_TYPES, fmtDate, isIn } from "@/lib/crm";

export const dynamic = "force-dynamic";

function parseDay(raw?: string): Date {
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
}

export default async function IncentivesPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; type?: string }>;
}) {
  await requireRole("ADMIN", "MANAGER");
  if (!incentivesEnabled()) notFound();
  const { date, type = "" } = await searchParams;
  const day = parseDay(date);

  const links = await prisma.consultantSponsorship.findMany({
    where: {
      startDate: { lte: day },
      OR: [{ endDate: null }, { endDate: { gte: day } }],
      ...(isIn(SPONSORSHIP_TYPES, type) ? { type } : {}),
    },
    include: {
      sponsor: { include: { user: { select: { name: true } } } },
      consultant: { include: { user: { select: { name: true } } } },
    },
    orderBy: [{ startDate: "asc" }],
  });

  // regroupement par bénéficiaire (le référent)
  const bySponsor = new Map<string, { name: string; rows: typeof links }>();
  for (const l of links) {
    const g = bySponsor.get(l.sponsorId) ?? { name: l.sponsor.user.name, rows: [] };
    g.rows.push(l);
    bySponsor.set(l.sponsorId, g);
  }
  const groups = [...bySponsor.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, "fr"));

  return (
    <>
      <h1>Incentives</h1>
      <p className="muted small mb">
        Liens en vigueur à la date choisie : pour chaque bénéficiaire, les consultants dont l&apos;activité lui ouvre
        droit à un incentive. Le calcul des montants (sur les temps approuvés et les TJM) viendra quand les règles seront
        fixées.
      </p>
      <div className="panel">
        <form className="filters" method="get" style={{ gridTemplateColumns: "1fr 1fr auto" }}>
          <div>
            <label htmlFor="date">À la date du</label>
            <input id="date" name="date" type="date" defaultValue={day.toISOString().slice(0, 10)} />
          </div>
          <div>
            <label htmlFor="type">Type</label>
            <select id="type" name="type" defaultValue={type}>
              <option value="">Tous</option>
              {SPONSORSHIP_TYPES.map((t) => <option key={t} value={t}>{SPONSORSHIP_LABELS[t]}</option>)}
            </select>
          </div>
          <button type="submit" className="secondary">Afficher</button>
        </form>
      </div>

      {groups.length === 0 && (
        <div className="panel"><p className="muted">Aucun lien d&apos;incentive en vigueur au {fmtDate(day)}.</p></div>
      )}
      {groups.map(([sponsorId, g]) => (
        <div className="panel" key={sponsorId}>
          <h2><Link href={`/profiles/${sponsorId}`}>{g.name}</Link> <span className="muted small">· {g.rows.length} lien(s)</span></h2>
          <table>
            <thead><tr><th>Consultant</th><th>Type</th><th>Depuis</th><th>Jusqu&apos;au</th><th>Part</th></tr></thead>
            <tbody>
              {g.rows.map((l) => (
                <tr key={l.id}>
                  <td><Link href={`/profiles/${l.consultantId}#incentives`}>{l.consultant.user.name}</Link></td>
                  <td>{SPONSORSHIP_LABELS[l.type]}</td>
                  <td className="small">{fmtDate(l.startDate)}</td>
                  <td className="small">{l.endDate ? fmtDate(l.endDate) : "—"}</td>
                  <td>{l.sharePercent != null ? `${Number(l.sharePercent)} %` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}
