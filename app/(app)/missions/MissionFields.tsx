import { MISSION_STATUSES, MISSION_STATUS_LABELS } from "@/lib/missions";

type Defaults = {
  title?: string;
  accountId?: string | null;
  opportunityId?: string | null;
  status?: string;
  managerId?: string;
  startDate?: string | null; // AAAA-MM-JJ
  endDate?: string | null;
  budget?: number | null;
  description?: string | null;
};

/** Champs du formulaire de mission, partagés par la création et l'édition. */
export function MissionFields({
  m = {},
  accounts,
  opportunities,
  managers,
  accountLocked,
}: {
  m?: Defaults;
  accounts: { id: string; name: string }[];
  opportunities: { id: string; title: string; account: { name: string } }[];
  managers: { id: string; name: string }[];
  /** Raison pour laquelle compte et opportunité ne peuvent plus changer (édition). */
  accountLocked?: string;
}) {
  return (
    <div className="form-grid">
      <div className="full">
        <label htmlFor="title">Titre</label>
        <input id="title" name="title" required defaultValue={m.title} />
      </div>
      {accountLocked ? (
        <div className="full">
          <input type="hidden" name="accountId" value={m.accountId ?? ""} />
          <input type="hidden" name="opportunityId" value={m.opportunityId ?? ""} />
          <label htmlFor="accountId-locked">Compte et opportunité</label>
          <select id="accountId-locked" disabled defaultValue={m.accountId ?? ""}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <p className="muted small" style={{ margin: "4px 0 0" }}>{accountLocked}</p>
        </div>
      ) : (
        <>
          <div>
            <label htmlFor="accountId">Compte (si pas d&apos;opportunité liée)</label>
            <select id="accountId" name="accountId" defaultValue={m.opportunityId ? "" : m.accountId ?? ""}>
              <option value="">— Celui de l&apos;opportunité —</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="opportunityId">Opportunité liée (optionnel)</label>
            <select id="opportunityId" name="opportunityId" defaultValue={m.opportunityId ?? ""}>
              <option value="">— Aucune —</option>
              {opportunities.map((o) => <option key={o.id} value={o.id}>{o.title} — {o.account.name}</option>)}
            </select>
          </div>
        </>
      )}
      <div>
        <label htmlFor="status">Statut</label>
        <select id="status" name="status" defaultValue={m.status ?? "DRAFT"}>
          {MISSION_STATUSES.map((s) => <option key={s} value={s}>{MISSION_STATUS_LABELS[s]}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="managerId">Manager</label>
        <select id="managerId" name="managerId" required defaultValue={m.managerId ?? managers[0]?.id}>
          {managers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="startDate">Date de début</label>
        <input id="startDate" name="startDate" type="date" required defaultValue={m.startDate ?? ""} />
      </div>
      <div>
        <label htmlFor="endDate">Date de fin prévue</label>
        <input id="endDate" name="endDate" type="date" defaultValue={m.endDate ?? ""} />
      </div>
      <div>
        <label htmlFor="budget">Budget (€)</label>
        <input id="budget" name="budget" type="number" step="0.01" min="0" defaultValue={m.budget ?? ""} />
      </div>
      <div className="full">
        <label htmlFor="description">Description</label>
        <textarea id="description" name="description" defaultValue={m.description ?? ""} />
      </div>
    </div>
  );
}
