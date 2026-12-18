import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { ContactLinks } from "../../contacts/ContactLinks";
import { History } from "@/components/History";
import { MISSION_STATUS_LABELS } from "@/lib/missions";
import { addMilestoneAction, updateBillingAction, updateMilestoneAction, updateMissionStatusAction, removeStaffingAction, updateStaffingRatesAction } from "./actions";
import { StaffingForm } from "./StaffingForm";
import { fmtEur, missionToDate } from "@/lib/margin";
import { canSeeSellRate, marginView, redactStaffing } from "@/lib/rates-access";

const MILESTONE_LABELS = { PLANNED: "Prévu", INVOICED: "Facturé", CANCELLED: "Annulé" } as const;

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  OPEN: "Ouverte",
  ACTIVE: "Active",
  ON_HOLD: "En pause",
  CLOSED: "Clôturée",
};

export default async function MissionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string; consultant?: string }>;
}) {
  const user = await requireStaff();
  const { id } = await params;
  const { error, saved, consultant: proposed } = await searchParams;

  const mission = await prisma.mission.findUnique({
    where: { id },
    include: {
      manager: true,
      opportunity: true,
      account: true,
      contacts: { include: { contact: true }, orderBy: { contact: { lastName: "asc" } } },
      milestones: { orderBy: { dueDate: "asc" } },
      staffings: {
        include: { consultant: { include: { user: true } } },
        orderBy: { startDate: "asc" },
      },
    },
  });
  if (!mission) notFound();

  const canManage = ["ADMIN", "MANAGER"].includes(user.role);
  const isAdmin = user.role === "ADMIN";
  // spec F3 "Who sees what": rates removed from the rows before rendering
  const seeSell = canSeeSellRate(user, mission);
  const margin = seeSell ? marginView(user) : "none";
  const seeMoney = seeSell;
  const staffings = mission.staffings.map((s) => {
    const r = redactStaffing(s, user, { managerId: mission.managerId, consultantUserId: s.consultant.userId });
    return isAdmin ? r : { ...r, consultant: { ...r.consultant, dailyCost: null, targetRate: null } };
  });
  const toDate = margin !== "none" ? await missionToDate(mission.id, new Date()) : null;
  const milestoneSum = mission.milestones.filter((m) => m.status !== "CANCELLED").reduce((t, m) => t + Number(m.amount), 0);
  const consultants = canManage
    ? await prisma.consultant.findMany({
        where: { active: true },
        include: { user: true },
        orderBy: { user: { name: "asc" } },
      })
    : [];

  return (
    <>
      {error && <div className="banner banner--danger" role="alert">{error}</div>}
      {saved && <div className="banner banner--success" role="status">Mission enregistrée.</div>}
      <div className="page-head">
        <h1>{mission.title}</h1>
        <div className="row">
          <span className={`badge ${mission.status}`}>{STATUS_LABELS[mission.status]}</span>
          {canManage && <Link className="btn" href={`/missions/${mission.id}/edit`}>Modifier la mission</Link>}
        </div>
      </div>

      <div className="card">
        <h2>Détails</h2>
        <div className="form-grid">
          <div><span className="muted small">Compte</span><br /><Link href={`/accounts/${mission.account.id}`}>{mission.account.name}</Link></div>
          <div><span className="muted small">Manager</span><br />{mission.manager.name}</div>
          <div>
            <span className="muted small">Période</span><br />
            {new Date(mission.startDate).toLocaleDateString("fr-FR")}
            {mission.endDate ? ` → ${new Date(mission.endDate).toLocaleDateString("fr-FR")}` : " → …"}
          </div>
          <div>
            <span className="muted small">Budget</span><br />
            {mission.budget ? `${Number(mission.budget).toLocaleString("fr-FR")} €` : "—"}
          </div>
          {mission.opportunity && (
            <div>
              <span className="muted small">Opportunité liée</span><br />
              <Link href={`/opportunities/${mission.opportunity.id}`}>{mission.opportunity.title}</Link>
            </div>
          )}
          <div className="full"><span className="muted small">Description</span><br />{mission.description ?? "—"}</div>
        </div>

        {canManage && (
          <form action={updateMissionStatusAction} className="mt row">
            <input type="hidden" name="missionId" value={mission.id} />
            <select key={mission.status} name="status" defaultValue={mission.status}>
              {Object.entries(STATUS_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <button className="secondary" type="submit">Changer le statut</button>
          </form>
        )}
      </div>

      <ContactLinks
        kind="mission"
        entityId={mission.id}
        account={mission.account}
        links={mission.contacts}
        canEdit={["ADMIN", "COMMERCIAL", "MANAGER"].includes(user.role)}
      />

      {seeMoney && (
        <div className="card" id="facturation">
          <div className="row space-between">
            <h2>Facturation</h2>
            <span className="chip">{mission.billingType === "FIXED_PRICE" ? "Forfait" : "Régie (au jour)"}</span>
          </div>
          {mission.billingType === "FIXED_PRICE" && (
            <>
              <p style={{ margin: "4px 0 12px" }}>
                Montant forfaitaire <strong className="num">{mission.fixedAmount ? fmtEur(Number(mission.fixedAmount)) : "à renseigner"}</strong>
                {" · "}jalons <strong className="num">{fmtEur(milestoneSum)}</strong>
                {mission.fixedAmount && Math.abs(milestoneSum - Number(mission.fixedAmount)) > 0.005 && <span className="chip chip--warning" style={{ marginLeft: 8 }}>La somme des jalons doit égaler le forfait</span>}
              </p>
              <table className="table">
                <thead><tr><th>Jalon</th><th>Échéance</th><th className="r">Montant</th><th>Statut</th>{isAdmin && <th />}</tr></thead>
                <tbody>
                  {mission.milestones.map((m) => (
                    <tr key={m.id}>
                      <td>{m.label}</td>
                      <td className="num">{m.dueDate.toLocaleDateString("fr-FR", { timeZone: "UTC" })}</td>
                      <td className="num r">{fmtEur(Number(m.amount))}</td>
                      <td><span className={`chip ${m.status === "INVOICED" ? "chip--success" : m.status === "CANCELLED" ? "chip--outline" : ""}`}>{MILESTONE_LABELS[m.status]}</span></td>
                      {isAdmin && (
                        <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                          <form action={updateMilestoneAction} className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
                            <input type="hidden" name="milestoneId" value={m.id} />
                            {m.status !== "INVOICED" && <button className="secondary small" name="intent" value="invoiced">Facturé</button>}
                            {m.status !== "PLANNED" && <button className="secondary small" name="intent" value="planned">Prévu</button>}
                            {m.status !== "CANCELLED" && <button className="secondary small" name="intent" value="cancelled">Annuler</button>}
                            <button className="danger small" name="intent" value="delete">Supprimer</button>
                          </form>
                        </td>
                      )}
                    </tr>
                  ))}
                  {mission.milestones.length === 0 && <tr><td colSpan={5} className="muted">Aucun jalon.</td></tr>}
                </tbody>
              </table>
              {isAdmin && (
                <form action={addMilestoneAction} className="mt form-grid">
                  <input type="hidden" name="missionId" value={mission.id} />
                  <div><label htmlFor="ms-label">Libellé</label><input id="ms-label" name="label" required placeholder="Recette du lot 1" /></div>
                  <div><label htmlFor="ms-amount">Montant (€ HT)</label><input id="ms-amount" name="amount" type="number" step="0.01" min="0.01" required /></div>
                  <div><label htmlFor="ms-due">Échéance</label><input id="ms-due" name="dueDate" type="date" required /></div>
                  <div style={{ alignSelf: "end" }}><button className="secondary" type="submit">Ajouter le jalon</button></div>
                </form>
              )}
            </>
          )}
          {isAdmin && (
            <form action={updateBillingAction} className="mt row" style={{ flexWrap: "wrap" }}>
              <input type="hidden" name="missionId" value={mission.id} />
              <select name="billingType" defaultValue={mission.billingType} aria-label="Type de facturation">
                <option value="TIME_AND_MATERIALS">Régie (au jour)</option>
                <option value="FIXED_PRICE">Forfait</option>
              </select>
              <input name="fixedAmount" type="number" step="0.01" min="0.01" placeholder="Montant forfaitaire (€ HT)" aria-label="Montant forfaitaire" defaultValue={mission.fixedAmount ? Number(mission.fixedAmount) : ""} />
              <button className="secondary" type="submit">Enregistrer la facturation</button>
            </form>
          )}
          {toDate && margin !== "none" && (
            <div className="mt" id="marge">
              <h3 style={{ fontSize: 14, margin: "8px 0" }}>Marge à date <span className="muted small">(jours validés{mission.billingType === "FIXED_PRICE" ? ", jalons échus" : ""})</span></h3>
              {toDate.overBudget && (
                <div className="banner banner--warning" role="alert"><span>Le coût consommé atteint {Math.round((toDate.costShare ?? 0) * 100)} % du forfait (seuil d&apos;alerte : 80 %).</span></div>
              )}
              <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
                <span>Jours <strong className="num">{toDate.days.toLocaleString("fr-FR")}</strong></span>
                {margin === "full" && <span>Chiffre d&apos;affaires <strong className="num">{fmtEur(toDate.revenue)}</strong></span>}
                {margin === "full" && <span>Coût <strong className="num">{fmtEur(toDate.cost)}</strong></span>}
                {margin === "full" && <span>Marge <strong className="num">{fmtEur(toDate.margin)}</strong></span>}
                <span>Taux de marge <strong className="num">{toDate.marginPct === null ? "—" : `${Math.round(toDate.marginPct * 1000) / 10} %`}</strong></span>
                {toDate.incomplete > 0 && <span className="chip chip--danger">Taux à renseigner sur {toDate.incomplete} staffing{toDate.incomplete > 1 ? "s" : ""}</span>}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <h2>Staffing</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Consultant</th><th>Rôle</th><th>Allocation</th><th>Période</th>
              {seeSell && <th>TJM client</th>}
              {isAdmin && <th>Taux consultant / coût</th>}
              {margin !== "none" && <th>Marge</th>}
              <th></th>
            </tr>
          </thead>
          <tbody>
            {staffings.map((s) => {
              const row = toDate?.rows.find((r) => r.staffingId === s.id);
              return (
                <tr key={s.id}>
                  <td><Link href={`/profiles/${s.consultantId}`}>{s.consultant.user.name}</Link>{s.consultant.contractType === "EMPLOYEE" && <span className="chip chip--accent" style={{ marginLeft: 6 }}>salarié</span>}</td>
                  <td>{s.role}</td>
                  <td>{s.allocation} %</td>
                  <td className="small">
                    {new Date(s.startDate).toLocaleDateString("fr-FR")}
                    {s.endDate ? ` → ${new Date(s.endDate).toLocaleDateString("fr-FR")}` : " → …"}
                  </td>
                  {seeSell && <td className="num">{"sellRate" in s && s.sellRate != null ? fmtEur(Number(s.sellRate)) : mission.billingType === "FIXED_PRICE" ? <span className="muted">forfait</span> : <span style={{ color: "var(--danger-ink)" }}>À renseigner</span>}</td>}
                  {isAdmin && (
                    <td className="num">
                      {s.consultant.contractType === "EMPLOYEE"
                        ? s.consultant.dailyCost != null ? <>{fmtEur(Number(s.consultant.dailyCost))} <span className="muted small">coût</span></> : <span style={{ color: "var(--danger-ink)" }}>Coût à renseigner</span>
                        : "consultantRate" in s && s.consultantRate != null ? fmtEur(Number(s.consultantRate)) : <span style={{ color: "var(--danger-ink)" }}>À renseigner</span>}
                    </td>
                  )}
                  {margin !== "none" && (
                    <td className="num small">
                      {row && row.margin !== null ? (margin === "full" ? `${fmtEur(row.margin)} · ` : "") + (row.marginPct === null ? "—" : `${Math.round(row.marginPct * 1000) / 10} %`) : "—"}
                    </td>
                  )}
                  <td>
                    {canManage && (
                      <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                        {seeSell && (
                          <details className="popover">
                            <summary className="btn btn--secondary btn--sm">Taux</summary>
                            <form action={updateStaffingRatesAction} className="popover-body" style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 240 }}>
                              <input type="hidden" name="staffingId" value={s.id} />
                              <label htmlFor={`sell-${s.id}`}>TJM client (€ HT)</label>
                              <input id={`sell-${s.id}`} name="sellRate" type="number" step="0.01" min="0.01" defaultValue={"sellRate" in s && s.sellRate != null ? Number(s.sellRate) : ""} />
                              {isAdmin && s.consultant.contractType === "FREELANCE" && (
                                <>
                                  <label htmlFor={`cons-${s.id}`}>Taux consultant (€ HT)</label>
                                  <input id={`cons-${s.id}`} name="consultantRate" type="number" step="0.01" min="0.01" defaultValue={"consultantRate" in s && s.consultantRate != null ? Number(s.consultantRate) : ""} />
                                </>
                              )}
                              <label className="small" style={{ display: "flex", gap: 6 }}><input type="checkbox" name="confirmNegative" /> Confirmer une marge négative</label>
                              <button type="submit">Enregistrer les taux</button>
                            </form>
                          </details>
                        )}
                        <form action={removeStaffingAction}>
                          <input type="hidden" name="staffingId" value={s.id} />
                          <input type="hidden" name="missionId" value={mission.id} />
                          <button className="danger small" type="submit">Retirer</button>
                        </form>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {staffings.length === 0 && (
              <tr><td colSpan={8} className="muted">Aucun consultant staffé.</td></tr>
            )}
          </tbody>
        </table>

        {canManage && (
          <StaffingForm
            missionId={mission.id}
            consultants={consultants.map((c) => ({ id: c.id, label: `${c.user.name} — ${c.title}`, freelance: c.contractType === "FREELANCE", targetRate: isAdmin && c.targetRate != null ? Number(c.targetRate) : null }))}
            showSellRate={seeSell}
            showConsultantRate={isAdmin}
            initialConsultantId={proposed}
          />
        )}
      </div>
      {canManage && <History targetType="Mission" targetId={mission.id} labels={{ status: MISSION_STATUS_LABELS }} />}
    </>
  );
}
