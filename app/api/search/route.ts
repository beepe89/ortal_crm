import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Global search of the dashboard (WO-006): accounts, opportunities, missions, consultants by name (ILIKE). Staff only. */
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword || user.role === "CONSULTANT") return NextResponse.json({ results: [] }, { status: 403 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json({ results: [] });
  const like = { contains: q, mode: "insensitive" as const };
  const [accounts, opportunities, missions, consultants] = await Promise.all([
    prisma.account.findMany({ where: { name: like }, select: { id: true, name: true, status: true }, take: 5, orderBy: { name: "asc" } }),
    prisma.opportunity.findMany({ where: { OR: [{ title: like }, { account: { name: like } }] }, select: { id: true, title: true, account: { select: { name: true } } }, take: 5, orderBy: { updatedAt: "desc" } }),
    prisma.mission.findMany({ where: { OR: [{ title: like }, { account: { name: like } }] }, select: { id: true, title: true, account: { select: { name: true } } }, take: 5, orderBy: { startDate: "desc" } }),
    prisma.consultant.findMany({ where: { user: { name: like } }, select: { id: true, title: true, user: { select: { name: true } } }, take: 5, orderBy: { user: { name: "asc" } } }),
  ]);
  return NextResponse.json({
    results: [
      ...accounts.map((a) => ({ type: "Compte", label: a.name, sub: a.status === "CLIENT" ? "Client" : a.status === "PROSPECT" ? "Prospect" : "Compte", href: `/accounts/${a.id}` })),
      ...opportunities.map((o) => ({ type: "Opportunité", label: o.title, sub: o.account.name, href: `/opportunities/${o.id}` })),
      ...missions.map((m) => ({ type: "Mission", label: m.title, sub: m.account.name, href: `/missions/${m.id}` })),
      ...consultants.map((c) => ({ type: "Consultant", label: c.user.name, sub: c.title, href: `/profiles/${c.id}` })),
    ],
  });
}
