import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { loadActuals, loadIdle, periodRange, totals, type Period } from "@/lib/margin";
import { monthOf, parseMonth } from "@/lib/calendar";

export const dynamic = "force-dynamic";

/** XLSX of /finance (ADMIN): one row per staffing (and per fixed-price mission's milestones), totals, idle cost. */
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return NextResponse.redirect(new URL("/login", req.url));
  if (user.role !== "ADMIN") return new NextResponse("Accès réservé aux administrateurs.", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const period: Period = sp.get("period") === "quarter" || sp.get("period") === "year" ? (sp.get("period") as Period) : "month";
  const range = periodRange(period, parseMonth(sp.get("month")) ?? monthOf(new Date()));
  const rows = await loadActuals(range.from, range.to);
  const idle = await loadIdle(range.from, range.to);
  const t = totals(rows);

  const wb = new ExcelJS.Workbook();
  wb.creator = "Ortal CRM";
  const ws = wb.addWorksheet(`Marge ${range.label}`);
  ws.columns = [
    { header: "Consultant", key: "consultant", width: 26 },
    { header: "Contrat", key: "contract", width: 12 },
    { header: "Client", key: "client", width: 24 },
    { header: "Mission", key: "mission", width: 36 },
    { header: "Facturation", key: "billing", width: 12 },
    { header: "Jours validés", key: "days", width: 14 },
    { header: "TJM vente", key: "sell", width: 12 },
    { header: "Coût jour", key: "cost_rate", width: 12 },
    { header: "Chiffre d'affaires", key: "revenue", width: 16 },
    { header: "Coût", key: "cost", width: 14 },
    { header: "Marge", key: "margin", width: 14 },
    { header: "Taux de marge", key: "pct", width: 14 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow({
      consultant: r.consultantName, contract: r.contractType === "EMPLOYEE" ? "Salarié" : r.contractType === "FREELANCE" ? "Freelance" : "", client: r.accountName,
      mission: r.missionTitle, billing: r.billingType === "FIXED_PRICE" ? "Forfait" : "Régie", days: r.days,
      sell: r.sellRate, cost_rate: r.costRate, revenue: r.revenue, cost: r.cost, margin: r.margin, pct: r.marginPct,
    });
  }
  const total = ws.addRow({ consultant: "Total", days: t.days, revenue: t.revenue, cost: t.cost, margin: t.margin, pct: t.marginPct });
  total.font = { bold: true };
  if (idle.length) {
    ws.addRow({});
    ws.addRow({ consultant: "Intercontrat salariés" }).font = { bold: true };
    for (const i of idle) ws.addRow({ consultant: i.name, contract: "Salarié", days: i.days, cost: i.cost });
  }
  for (const k of ["sell", "cost_rate", "revenue", "cost", "margin"]) ws.getColumn(k).numFmt = '#,##0.00 "€"';
  ws.getColumn("days").numFmt = "0.0";
  ws.getColumn("pct").numFmt = "0.0%";
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.headerFooter.oddHeader = `Ortal CRM — marge ${range.label} (confidentiel)`;
  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="ortal-marge-${range.from.toISOString().slice(0, 7)}-${period}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
