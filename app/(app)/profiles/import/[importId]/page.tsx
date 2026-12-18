import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { loadImportForUser } from "@/lib/profile-loaders";
import { ReviewScreen } from "../../ImportScreens";

export const dynamic = "force-dynamic";

export default async function NewProfileImportReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ importId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requireUser();
  const { importId } = await params;
  const { error } = await searchParams;
  const imp = await loadImportForUser(user, importId);
  if (!imp) notFound();
  if (imp.consultantId) redirect(`/profiles/${imp.consultantId}/import/${imp.id}`);
  return <ReviewScreen imp={imp} error={error} />;
}
