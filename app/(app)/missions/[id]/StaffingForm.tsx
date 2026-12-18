"use client";

import { useState } from "react";
import { addStaffingAction } from "./actions";

/** Add a staffing; the consultant rate is pre-filled from the consultant's reference rate (spec F3). */
export function StaffingForm({
  missionId,
  consultants,
  showSellRate,
  showConsultantRate,
  initialConsultantId,
}: {
  missionId: string;
  consultants: { id: string; label: string; freelance: boolean; targetRate: number | null }[];
  showSellRate: boolean;
  showConsultantRate: boolean;
  /** Pre-selected consultant ("Proposer" from an opportunity's pre-matching). */
  initialConsultantId?: string;
}) {
  const [cid, setCid] = useState(consultants.some((c) => c.id === initialConsultantId) ? initialConsultantId! : consultants[0]?.id ?? "");
  const current = consultants.find((c) => c.id === cid);
  const [rate, setRate] = useState(current?.targetRate ? String(current.targetRate) : "");
  return (
    <form action={addStaffingAction} className="mt" id="staffing">
      <input type="hidden" name="missionId" value={missionId} />
      <div className="form-grid">
        <div>
          <label htmlFor="consultantId">Consultant</label>
          <select
            id="consultantId"
            name="consultantId"
            required
            value={cid}
            onChange={(e) => {
              setCid(e.target.value);
              const c = consultants.find((x) => x.id === e.target.value);
              setRate(c?.targetRate ? String(c.targetRate) : "");
            }}
          >
            {consultants.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="role">Rôle sur la mission</label>
          <input id="role" name="role" required placeholder="Chef de projet, expert FI…" />
        </div>
        <div>
          <label htmlFor="allocation">Allocation (%)</label>
          <input id="allocation" name="allocation" type="number" min="1" max="100" defaultValue="100" required />
        </div>
        {showSellRate && (
          <div>
            <label htmlFor="sellRate">TJM client (€ HT)</label>
            <input id="sellRate" name="sellRate" type="number" step="0.01" min="0.01" />
          </div>
        )}
        {showConsultantRate && current?.freelance && (
          <div>
            <label htmlFor="consultantRate">Taux consultant (€ HT)</label>
            <input id="consultantRate" name="consultantRate" type="number" step="0.01" min="0.01" value={rate} onChange={(e) => setRate(e.target.value)} />
            <span className="muted small">Pré-rempli avec son TJM de référence.</span>
          </div>
        )}
        <div>
          <label htmlFor="startDate">Début</label>
          <input id="startDate" name="startDate" type="date" required />
        </div>
        <div>
          <label htmlFor="endDate">Fin</label>
          <input id="endDate" name="endDate" type="date" />
        </div>
      </div>
      <div className="mt row">
        <button type="submit">Staffer le consultant</button>
        {showSellRate && (
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" name="confirmNegative" /> Confirmer une marge négative
          </label>
        )}
      </div>
    </form>
  );
}
