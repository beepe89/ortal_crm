import { prisma } from "@/lib/prisma";
import { AUDIT_LABELS, FIELD_LABELS } from "@/lib/audit";

type Change = { from?: string | null; to?: string | null };

const DATE_FIELDS = new Set(["startDate", "endDate", "expectedStart", "obtainedAt"]);
const MONEY_FIELDS = new Set(["budget", "dailyRate", "estimatedAmount", "targetRate", "dailyCost", "sellRate", "consultantRate", "fixedAmount"]);
const ID_FIELDS = new Set(["accountId", "managerId", "ownerId", "opportunityId"]);

/**
 * Historique (journal d'audit) d'une entité, avant → après, noms et formats lisibles.
 * `labels` : libellés de valeurs par champ (ex. statut, séniorité).
 */
export async function History({
  targetType,
  targetId,
  labels = {},
}: {
  targetType: string;
  targetId: string;
  labels?: Record<string, Record<string, string>>;
}) {
  const log = await prisma.auditLog.findMany({
    where: { targetType, targetId },
    include: { actor: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  const ids = new Set<string>();
  for (const l of log) {
    for (const [k, v] of Object.entries((l.details ?? {}) as Record<string, Change>)) {
      if (ID_FIELDS.has(k) && v && typeof v === "object") [v.from, v.to].forEach((x) => x && ids.add(x));
    }
  }
  const [accounts, users, opps] = await Promise.all([
    prisma.account.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } }),
    prisma.opportunity.findMany({ where: { id: { in: [...ids] } }, select: { id: true, title: true } }),
  ]);
  const names = new Map<string, string>([
    ...accounts.map((a) => [a.id, a.name] as [string, string]),
    ...users.map((u) => [u.id, u.name] as [string, string]),
    ...opps.map((o) => [o.id, o.title] as [string, string]),
  ]);
  const show = (k: string, v: string | null | undefined) => {
    if (v == null || v === "") return "—";
    if (labels[k]?.[v]) return labels[k][v];
    if (MONEY_FIELDS.has(k)) return `${Number(v).toLocaleString("fr-FR")} €`;
    if (DATE_FIELDS.has(k)) return new Date(`${v.slice(0, 10)}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC" });
    if (k === "allocation") return `${v} %`;
    return names.get(v) ?? v;
  };
  const describe = (details: unknown) =>
    Object.entries((details ?? {}) as Record<string, Change | string>)
      .filter(([, v]) => v && typeof v === "object" && ("from" in v || "to" in v))
      .map(([k, v]) => {
        const c = v as Change;
        return `${FIELD_LABELS[k] ?? k} : ${show(k, c.from)} → ${show(k, c.to)}`;
      })
      .join(" · ");

  return (
    <div className="panel">
      <h2>Historique</h2>
      {log.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>Aucune modification enregistrée.</p>
      ) : (
        <table>
          <thead><tr><th>Date</th><th>Action</th><th>Détail</th><th>Par</th></tr></thead>
          <tbody>
            {log.map((l) => (
              <tr key={l.id}>
                <td className="small">{l.createdAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" })}</td>
                <td>{AUDIT_LABELS[l.action] ?? l.action}</td>
                <td className="small">{describe(l.details)}</td>
                <td className="small">{l.actor?.name ?? "Système"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
