import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { canImportCv } from "@/lib/profile-access";
import { UploadScreen } from "../../ImportScreens";

export const dynamic = "force-dynamic";

export default async function ProfileImportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const c = await prisma.consultant.findUnique({ where: { id }, include: { user: { select: { name: true } } } });
  if (!c) notFound();
  if (!canImportCv(user, c)) redirect(`/profiles/${id}`);
  return <UploadScreen consultant={{ id: c.id, name: c.user.name }} error={error} />;
}
