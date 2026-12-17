import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser, MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { changePasswordAction } from "./actions";

export const dynamic = "force-dynamic";

// Hors du groupe (app) : accessible même quand un changement de mot de passe est imposé.
export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { error } = await searchParams;

  return (
    <div className="login-wrap">
      <div className="panel">
        <h1>Changer mon mot de passe</h1>
        {user.mustChangePassword ? (
          <p className="muted">
            Votre mot de passe a été attribué par un administrateur. Choisissez-en un nouveau pour continuer.
          </p>
        ) : (
          <p className="muted">Connecté en tant que {user.email}.</p>
        )}
        {error && <div className="error-box">{error}</div>}
        <form action={changePasswordAction}>
          <label htmlFor="current">Mot de passe actuel</label>
          <input id="current" name="current" type="password" required autoComplete="current-password" />
          <label htmlFor="next">Nouveau mot de passe ({MIN_PASSWORD_LENGTH} caractères minimum)</label>
          <input id="next" name="next" type="password" required minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password" />
          <label htmlFor="confirm">Confirmer le nouveau mot de passe</label>
          <input id="confirm" name="confirm" type="password" required minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password" />
          <div className="mt row">
            <button type="submit">Enregistrer</button>
            {!user.mustChangePassword && <Link href="/dashboard">Annuler</Link>}
          </div>
        </form>
      </div>
    </div>
  );
}
