-- F1 : comptes rendus d'activité mensuels en jours (CRA), en remplacement des timesheets en heures.
-- D1 : la base de production ne contenait aucune ligne Timesheet / TimesheetEntry (vérifié le 18/12/2026),
-- les tables sont donc supprimées sans conversion.

-- CreateEnum
CREATE TYPE "ActivityStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'VALIDATED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ActivityKind" AS ENUM ('BILLABLE', 'INTERNAL', 'ABSENCE');

-- DropForeignKey
ALTER TABLE "Timesheet" DROP CONSTRAINT "Timesheet_consultantId_fkey";

-- DropForeignKey
ALTER TABLE "Timesheet" DROP CONSTRAINT "Timesheet_approvedBy_fkey";

-- DropForeignKey
ALTER TABLE "TimesheetEntry" DROP CONSTRAINT "TimesheetEntry_timesheetId_fkey";

-- DropForeignKey
ALTER TABLE "TimesheetEntry" DROP CONSTRAINT "TimesheetEntry_missionId_fkey";

-- DropTable
DROP TABLE "Timesheet";

-- DropTable
DROP TABLE "TimesheetEntry";

-- DropEnum
DROP TYPE "TSStatus";

-- CreateTable
CREATE TABLE "ActivityReport" (
    "id" TEXT NOT NULL,
    "consultantId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "status" "ActivityStatus" NOT NULL DEFAULT 'DRAFT',
    "comment" TEXT,
    "submittedAt" TIMESTAMP(3),
    "submittedById" TEXT,
    "validatedById" TEXT,
    "validatedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActivityReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityEntry" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kind" "ActivityKind" NOT NULL,
    "staffingId" TEXT,
    "days" DECIMAL(2,1) NOT NULL,
    "comment" TEXT,

    CONSTRAINT "ActivityEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ActivityReport_status_idx" ON "ActivityReport"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityReport_consultantId_month_key" ON "ActivityReport"("consultantId", "month");

-- CreateIndex
CREATE INDEX "ActivityEntry_reportId_idx" ON "ActivityEntry"("reportId");

-- CreateIndex
CREATE INDEX "ActivityEntry_staffingId_idx" ON "ActivityEntry"("staffingId");

-- AddForeignKey
ALTER TABLE "ActivityReport" ADD CONSTRAINT "ActivityReport_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "Consultant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityReport" ADD CONSTRAINT "ActivityReport_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityReport" ADD CONSTRAINT "ActivityReport_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityEntry" ADD CONSTRAINT "ActivityEntry_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ActivityReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityEntry" ADD CONSTRAINT "ActivityEntry_staffingId_fkey" FOREIGN KEY ("staffingId") REFERENCES "Staffing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Contraintes de valeurs (écrites à la main, Prisma ne sait pas les exprimer)
ALTER TABLE "ActivityEntry" ADD CONSTRAINT "ActivityEntry_days_check" CHECK ("days" IN (0.5, 1.0));
ALTER TABLE "ActivityEntry" ADD CONSTRAINT "ActivityEntry_billable_staffing_check" CHECK ("kind" <> 'BILLABLE' OR "staffingId" IS NOT NULL);
ALTER TABLE "ActivityReport" ADD CONSTRAINT "ActivityReport_month_check" CHECK (EXTRACT(DAY FROM "month") = 1);
