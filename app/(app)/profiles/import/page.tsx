import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canImportCv } from "@/lib/profile-access";
import { UploadScreen } from "../ImportScreens";

export const dynamic = "force-dynamic";

export default async function NewProfileImportPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  if (!canImportCv(user, null)) redirect("/profiles");
  const { error } = await searchParams;
  return <UploadScreen consultant={null} error={error} />;
}
