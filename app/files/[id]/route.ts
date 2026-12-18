import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { readStoredFile } from "@/lib/files";
import { canReadFile } from "@/lib/profile-loaders";

export const dynamic = "force-dynamic";

/** Streams a private file after checking that the user may see the record that owns it. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return NextResponse.redirect(new URL("/login", req.url));
  const { id } = await params;
  // same answer for "missing" and "forbidden": no hint that the file exists
  if (!(await canReadFile(user, id))) return new NextResponse("Fichier introuvable.", { status: 404 });
  const file = await prisma.storedFile.findUniqueOrThrow({ where: { id } });
  const bytes = await readStoredFile(file).catch(() => null);
  if (!bytes) return new NextResponse("Fichier introuvable.", { status: 404 });
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
