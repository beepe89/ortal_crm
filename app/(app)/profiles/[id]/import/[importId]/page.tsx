import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { loadImportForUser } from "@/lib/profile-loaders";
import { ReviewScreen } from "../../../ImportScreens";

export const dynamic = "force-dynamic";

export default async function ProfileImportReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; importId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requireUser();
  const { id, importId } = await params;
  const { error } = await searchParams;
  // the loader returns null when the user may not see this import: same 404 as a missing one
  const imp = await loadImportForUser(user, importId);
  if (!imp || imp.consultantId !== id) notFound();
  return <ReviewScreen imp={imp} error={error} />;
}
