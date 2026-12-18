import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { canEditSupplier } from "@/lib/profile-access";
import { SupplierForm } from "./SupplierForm";

export const dynamic = "force-dynamic";

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  if (!canEditSupplier(user)) redirect(`/profiles/${id}`);
  const c = await prisma.consultant.findUnique({ where: { id }, include: { user: { select: { name: true } }, supplier: true } });
  if (!c) notFound();
  const s = c.supplier;
  return (
    <>
      <nav className="breadcrumb" aria-label="Fil d'Ariane"><Link href="/profiles">Profils</Link> / <Link href={`/profiles/${c.id}`}>{c.user.name}</Link> / Fournisseur</nav>
      <h1>Fiche fournisseur</h1>
      {c.contractType === "EMPLOYEE" && (
        <div className="banner banner--warning"><span>{c.user.name} est salarié(e) : la fiche fournisseur ne concerne que les freelances.</span></div>
      )}
      {error && <div className="banner banner--danger" role="alert"><span>{error}</span></div>}
      <SupplierForm
        consultantId={c.id}
        verifiedSiren={s?.sirenVerifiedAt && s.siren ? s.siren : null}
        initial={{
          companyName: s?.companyName ?? "", legalForm: s?.legalForm ?? "", siren: s?.siren ?? "", siret: s?.siret ?? "",
          vatNumber: s?.vatNumber ?? "", address: s?.address ?? "", paymentTermsDays: s?.paymentTermsDays?.toString() ?? "",
          contractStart: day(s?.contractStart ?? null), contractEnd: day(s?.contractEnd ?? null), notes: s?.notes ?? "",
        }}
      />
    </>
  );
}
