import { ACCOUNT_STATUSES, ACCOUNT_STATUS_LABELS } from "@/lib/crm";

type Account = {
  name?: string;
  status?: string;
  sector?: string | null;
  siren?: string | null;
  website?: string | null;
  city?: string | null;
  notes?: string | null;
  ownerId?: string | null;
};

export function AccountFields({ a = {}, owners }: { a?: Account; owners: { id: string; name: string }[] }) {
  return (
    <div className="form-grid">
      <div>
        <label htmlFor="name">Raison sociale</label>
        <input id="name" name="name" defaultValue={a.name} required />
      </div>
      <div>
        <label htmlFor="status">Statut</label>
        <select id="status" name="status" defaultValue={a.status ?? "PROSPECT"}>
          {ACCOUNT_STATUSES.map((s) => <option key={s} value={s}>{ACCOUNT_STATUS_LABELS[s]}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="sector">Secteur</label>
        <input id="sector" name="sector" defaultValue={a.sector ?? ""} placeholder="Distribution, industrie, énergie…" />
      </div>
      <div>
        <label htmlFor="siren">SIREN</label>
        <input id="siren" name="siren" defaultValue={a.siren ?? ""} inputMode="numeric" placeholder="9 chiffres" />
      </div>
      <div>
        <label htmlFor="city">Ville</label>
        <input id="city" name="city" defaultValue={a.city ?? ""} />
      </div>
      <div>
        <label htmlFor="website">Site web</label>
        <input id="website" name="website" defaultValue={a.website ?? ""} />
      </div>
      <div>
        <label htmlFor="ownerId">Responsable du compte</label>
        <select id="ownerId" name="ownerId" defaultValue={a.ownerId ?? ""}>
          <option value="">— Aucun —</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </div>
      <div className="full">
        <label htmlFor="notes">Notes</label>
        <textarea id="notes" name="notes" defaultValue={a.notes ?? ""} />
      </div>
    </div>
  );
}
