import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { ROLE_LABELS, ROLES, SENIORITIES, SENIORITY_LABELS } from "@/lib/users";
import { CreateUserForm } from "../forms";

export default async function NewUserPage() {
  await requireRole("ADMIN");
  return (
    <>
      <p className="small"><Link href="/admin/users">← Comptes utilisateurs</Link></p>
      <h1>Nouveau compte</h1>
      <div className="panel">
        <CreateUserForm
          roles={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          seniorities={SENIORITIES.map((s) => ({ value: s, label: SENIORITY_LABELS[s] }))}
        />
      </div>
    </>
  );
}
