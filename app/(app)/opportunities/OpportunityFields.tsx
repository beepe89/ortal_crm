import Link from "next/link";
import { ACCOUNT_STATUS_LABELS, STAGES, STAGE_LABELS } from "@/lib/crm";
import { SKILL_LEVELS, DEFAULT_SKILL_LEVEL } from "@/lib/skill-levels";

type Defaults = {
  title?: string;
  accountId?: string;
  source?: string | null;
  stage?: string;
  ownerId?: string;
  estimatedAmount?: number | null;
  probability?: number | null;
  expectedStart?: string | null; // AAAA-MM-JJ
  durationMonths?: number | null;
  description?: string | null;
  skills?: Record<string, { level: number; headcount: number }>;
};

/** Champs du formulaire d'opportunité, partagés par la création et l'édition. */
export function OpportunityFields({
  o = {},
  accounts,
  owners,
  skills,
  accountLocked,
  newAccountNext,
}: {
  o?: Defaults;
  accounts: { id: string; name: string; status: keyof typeof ACCOUNT_STATUS_LABELS }[];
  owners: { id: string; name: string }[];
  skills: { id: string; name: string; category: string }[];
  /** Raison pour laquelle le compte ne peut pas être changé (édition). */
  accountLocked?: string;
  /** Lien « Nouveau compte » avec retour vers ce formulaire (création). */
  newAccountNext?: string;
}) {
  return (
    <div className="form-grid">
      <div className="full">
        <label htmlFor="title">Titre</label>
        <input id="title" name="title" required defaultValue={o.title} />
      </div>
      <div>
        <label htmlFor="accountId">Compte</label>
        {accountLocked ? (
          <>
            <input type="hidden" name="accountId" value={o.accountId} />
            <select id="accountId" disabled defaultValue={o.accountId}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <p className="muted small" style={{ margin: "4px 0 0" }}>{accountLocked}</p>
          </>
        ) : (
          <>
            <select id="accountId" name="accountId" required defaultValue={o.accountId ?? ""}>
              <option value="" disabled>Choisir un compte…</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({ACCOUNT_STATUS_LABELS[a.status]})</option>
              ))}
            </select>
            {newAccountNext && (
              <p className="small" style={{ margin: "4px 0 0" }}>
                <Link href={`/accounts/new?next=${encodeURIComponent(newAccountNext)}`}>Nouveau compte</Link>
              </p>
            )}
          </>
        )}
      </div>
      <div>
        <label htmlFor="source">Source</label>
        <input id="source" name="source" defaultValue={o.source ?? ""} placeholder="Appel d'offres, recommandation, prospection…" />
      </div>
      <div>
        <label htmlFor="stage">Étape</label>
        <select id="stage" name="stage" defaultValue={o.stage ?? "LEAD"}>
          {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="ownerId">Responsable</label>
        <select id="ownerId" name="ownerId" required defaultValue={o.ownerId ?? owners[0]?.id}>
          {owners.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="estimatedAmount">Montant estimé (€)</label>
        <input id="estimatedAmount" name="estimatedAmount" type="number" step="0.01" min="0" defaultValue={o.estimatedAmount ?? ""} />
      </div>
      <div>
        <label htmlFor="probability">Probabilité (%)</label>
        <input id="probability" name="probability" type="number" min="0" max="100" defaultValue={o.probability ?? ""} />
      </div>
      <div>
        <label htmlFor="expectedStart">Début prévu</label>
        <input id="expectedStart" name="expectedStart" type="date" defaultValue={o.expectedStart ?? ""} />
      </div>
      <div>
        <label htmlFor="durationMonths">Durée (mois)</label>
        <input id="durationMonths" name="durationMonths" type="number" min="1" max="120" defaultValue={o.durationMonths ?? ""} />
      </div>
      <div className="full">
        <label htmlFor="description">Description</label>
        <textarea id="description" name="description" defaultValue={o.description ?? ""} />
      </div>
      <div className="full">
        <label>Compétences requises (pour le pré-matching)</label>
        {skills.length === 0 && <p className="muted small">Aucune compétence définie.</p>}
        <div className="form-grid">
          {skills.map((s) => {
            const cur = o.skills?.[s.id];
            return (
              <div key={s.id} className="row">
                <input type="checkbox" id={`skill-${s.id}`} name={`skill-${s.id}`} value="on" defaultChecked={!!cur} style={{ width: "auto" }} />
                <label htmlFor={`skill-${s.id}`} style={{ margin: 0, fontWeight: 400, color: "var(--ink)" }}>
                  {s.name} <span className="muted">({s.category})</span>
                </label>
                <select name={`level-${s.id}`} aria-label={`Niveau requis ${s.name}`} defaultValue={String(cur?.level ?? DEFAULT_SKILL_LEVEL)} style={{ width: "110px" }}>
                  {SKILL_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                </select>
                <input
                  type="number"
                  name={`headcount-${s.id}`}
                  aria-label={`Effectif ${s.name}`}
                  defaultValue={String(cur?.headcount ?? 1)}
                  min="1"
                  title="Nombre de profils recherchés"
                  style={{ width: "70px" }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
