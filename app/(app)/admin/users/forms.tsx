"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { FormState } from "./actions";
import { createUserAction, resetPasswordAction, updateUserAction } from "./actions";

type Option = { value: string; label: string };

function Feedback({ state }: { state: FormState }) {
  if (!state) return null;
  if (!state.ok) return <div className="error-box" role="alert">{state.error}</div>;
  return <div className="notice-box" role="status">{state.message}</div>;
}

function TempPassword({ password }: { password: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="notice-box" role="status">
      <p style={{ margin: "0 0 8px" }}>
        Mot de passe temporaire, affiché une seule fois. Transmettez-le à la personne : il lui sera demandé
        d&apos;en choisir un nouveau à sa première connexion.
      </p>
      <div className="row">
        <span className="secret" data-testid="temp-password">{password}</span>
        <button
          type="button"
          className="secondary small"
          onClick={() => navigator.clipboard?.writeText(password).then(() => setCopied(true)).catch(() => {})}
        >
          {copied ? "Copié" : "Copier"}
        </button>
      </div>
    </div>
  );
}

export function CreateUserForm({ roles, seniorities }: { roles: Option[]; seniorities: Option[] }) {
  const [state, action, pending] = useActionState(createUserAction, null);
  const [withProfile, setWithProfile] = useState(true);

  if (state?.ok && state.password) {
    return (
      <>
        <Feedback state={state} />
        <TempPassword password={state.password} />
        <div className="row mt">
          <Link className="btn" href={`/admin/users/${state.userId}`}>Voir le compte</Link>
          <Link className="btn secondary" href="/admin/users">Retour à la liste</Link>
        </div>
      </>
    );
  }

  return (
    <form action={action}>
      <Feedback state={state} />
      <div className="form-grid">
        <div>
          <label htmlFor="name">Nom complet</label>
          <input id="name" name="name" required />
        </div>
        <div>
          <label htmlFor="email">Email (identifiant de connexion)</label>
          <input id="email" name="email" type="email" required />
        </div>
        <div>
          <label htmlFor="role">Rôle</label>
          <select id="role" name="role" defaultValue="CONSULTANT">
            {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
      </div>

      <label className="row" style={{ fontWeight: 400, color: "inherit", marginTop: 18 }}>
        <input
          type="checkbox"
          name="withProfile"
          checked={withProfile}
          onChange={(e) => setWithProfile(e.target.checked)}
          style={{ width: "auto" }}
        />
        Créer aussi le profil consultant (staffing, compétences, compte rendu d&apos;activité)
      </label>
      {withProfile && (
        <div className="form-grid">
          <div>
            <label htmlFor="title">Poste</label>
            <input id="title" name="title" required placeholder="Consultant SAP FI, chef de projet S/4HANA…" />
          </div>
          <div>
            <label htmlFor="seniority">Séniorité</label>
            <select id="seniority" name="seniority" defaultValue="CONFIRMED">
              {seniorities.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        </div>
      )}
      <p className="muted small mt">Un mot de passe temporaire sera généré et affiché une fois le compte créé.</p>
      <div className="row mt">
        <button type="submit" disabled={pending}>{pending ? "Création…" : "Créer le compte"}</button>
        <Link href="/admin/users">Annuler</Link>
      </div>
    </form>
  );
}

export function EditUserForm({
  user,
  roles,
}: {
  user: { id: string; name: string; email: string; role: string };
  roles: Option[];
}) {
  const [state, action, pending] = useActionState(updateUserAction, null);
  return (
    <form action={action}>
      <Feedback state={state} />
      <input type="hidden" name="userId" value={user.id} />
      <div className="form-grid">
        <div>
          <label htmlFor="name">Nom complet</label>
          <input id="name" name="name" defaultValue={user.name} required />
        </div>
        <div>
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" defaultValue={user.email} required />
        </div>
        <div>
          <label htmlFor="role">Rôle</label>
          <select id="role" name="role" defaultValue={user.role}>
            {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
      </div>
      <div className="row mt">
        <button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
      </div>
    </form>
  );
}

export function ResetPasswordForm({ userId, disabled }: { userId: string; disabled?: string }) {
  const [state, action, pending] = useActionState(resetPasswordAction, null);
  if (disabled) return <p className="muted small">{disabled}</p>;
  return (
    <form action={action}>
      {state?.ok && state.password ? <TempPassword password={state.password} /> : <Feedback state={state} />}
      <input type="hidden" name="userId" value={userId} />
      <p className="muted small">
        Génère un mot de passe temporaire, déconnecte la personne de tous ses appareils et lui impose d&apos;en
        choisir un nouveau.
      </p>
      <button type="submit" className="secondary" disabled={pending}>
        {pending ? "Réinitialisation…" : "Réinitialiser le mot de passe"}
      </button>
    </form>
  );
}
