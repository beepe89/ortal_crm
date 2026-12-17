import { redirect } from "next/navigation";
import { loginAction } from "./actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <div className="login-wrap">
      <div className="panel">
        <h1>Ortal CRM</h1>
        <p className="muted">Cabinet de conseil SAP — connexion</p>
        {error && <div className="error-box">{error}</div>}
        <form action={loginAction}>
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" />
          <label htmlFor="password">Mot de passe</label>
          <input id="password" name="password" type="password" required autoComplete="current-password" />
          <div className="mt">
            <button type="submit">Se connecter</button>
          </div>
        </form>
      </div>
    </div>
  );
}
