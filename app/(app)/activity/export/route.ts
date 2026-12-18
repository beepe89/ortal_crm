import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { formatMonth, monthLabel, parseMonth } from "@/lib/calendar";
import { STATUS_LABELS, num } from "@/lib/activity";
import { costRate, staffingFigures } from "@/lib/margin";

export const dynamic = "force-dynamic";

/** Export XLSX d'un mois (ADMIN) : une ligne par consultant × staffing, jours facturables. */
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return NextResponse.redirect(new URL("/login", req.url));
  if (user.role !== "ADMIN") return new NextResponse("Accès réservé aux administrateurs.", { status: 403 });

  const month = parseMonth(new URL(req.url).searchParams.get("month"));
  if (!month) return new NextResponse("Mois invalide (format AAAA-MM).", { status: 400 });

  const entries = await prisma.activityEntry.findMany({
    where: { kind: "BILLABLE", report: { month } },
    include: {
      report: { select: { status: true, consultant: { select: { user: { select: { name: true } } } } } },
      staffing: {
        select: {
          id: true, role: true, sellRate: true, consultantRate: true,
          consultant: { select: { contractType: true, dailyCost: true } },
          mission: { select: { title: true, billingType: true, account: { select: { name: true } } } },
        },
      },
    },
  });

  // regroupement consultant × staffing
  type Row = { consultant: string; client: string; mission: string; role: string; status: string; days: number; sell: number | null; cost_rate: number | null; billing: string; revenue?: number | null; cost?: number | null; margin?: number | null };
  const rows = new Map<string, Row & { billingType: "TIME_AND_MATERIALS" | "FIXED_PRICE" }>();
  for (const e of entries) {
    const s = e.staffing!;
    const key = `${e.report.consultant.user.name}|${s.id}`;
    const row = rows.get(key) ?? {
      consultant: e.report.consultant.user.name,
      client: s.mission.account.name,
      mission: s.mission.title,
      role: s.role,
      status: STATUS_LABELS[e.report.status],
      days: 0,
      sell: s.sellRate === null ? null : Number(s.sellRate),
      cost_rate: costRate(s),
      billing: s.mission.billingType === "FIXED_PRICE" ? "Forfait" : "Régie",
      billingType: s.mission.billingType,
    };
    row.days += num(e.days);
    rows.set(key, row);
  }
  // F3: rate, revenue, cost and margin columns (this export is reserved to ADMIN); fixed price: revenue comes from milestones
  for (const r of rows.values()) Object.assign(r, staffingFigures(r.days, r.sell, r.cost_rate, r.billingType));
  const sorted = [...rows.values()].sort((a, b) => a.consultant.localeCompare(b.consultant, "fr") || a.client.localeCompare(b.client, "fr"));

  const wb = new ExcelJS.Workbook();
  wb.creator = "Ortal CRM";
  const ws = wb.addWorksheet(`Activité ${formatMonth(month)}`);
  ws.columns = [
    { header: "Consultant", key: "consultant", width: 26 },
    { header: "Client", key: "client", width: 26 },
    { header: "Mission", key: "mission", width: 40 },
    { header: "Rôle", key: "role", width: 22 },
    { header: "Statut du compte rendu", key: "status", width: 22 },
    { header: "Jours facturables", key: "days", width: 18 },
    { header: "Facturation", key: "billing", width: 12 },
    { header: "TJM vente", key: "sell", width: 12 },
    { header: "Coût jour", key: "cost_rate", width: 12 },
    { header: "Chiffre d'affaires", key: "revenue", width: 16 },
    { header: "Coût", key: "cost", width: 14 },
    { header: "Marge", key: "margin", width: 14 },
  ];
  for (const k of ["sell", "cost_rate", "revenue", "cost", "margin"]) ws.getColumn(k).numFmt = '#,##0.00 "€"';
  ws.getRow(1).font = { bold: true };
  sorted.forEach(({ billingType: _b, ...r }) => ws.addRow(r));
  const total = ws.addRow({ consultant: "Total", days: sorted.reduce((s, r) => s + r.days, 0) });
  total.font = { bold: true };
  ws.getColumn("days").numFmt = "0.0";
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.headerFooter.oddHeader = `Ortal CRM — activité ${monthLabel(month)}`;

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="ortal-activite-${formatMonth(month)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
