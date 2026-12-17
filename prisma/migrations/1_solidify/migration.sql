-- DropForeignKey
ALTER TABLE "Consultant" DROP CONSTRAINT "Consultant_userId_fkey";

-- DropForeignKey
ALTER TABLE "Staffing" DROP CONSTRAINT "Staffing_missionId_fkey";

-- DropForeignKey
ALTER TABLE "Staffing" DROP CONSTRAINT "Staffing_consultantId_fkey";

-- DropForeignKey
ALTER TABLE "Timesheet" DROP CONSTRAINT "Timesheet_consultantId_fkey";

-- DropForeignKey
ALTER TABLE "TimesheetEntry" DROP CONSTRAINT "TimesheetEntry_missionId_fkey";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditLog_targetType_targetId_idx" ON "AuditLog"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_idx" ON "AuditLog"("actorId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "ConsultantSkill_skillId_idx" ON "ConsultantSkill"("skillId");

-- CreateIndex
CREATE INDEX "Certification_consultantId_idx" ON "Certification"("consultantId");

-- CreateIndex
CREATE INDEX "Experience_consultantId_idx" ON "Experience"("consultantId");

-- CreateIndex
CREATE INDEX "Opportunity_ownerId_idx" ON "Opportunity"("ownerId");

-- CreateIndex
CREATE INDEX "OpportunitySkill_skillId_idx" ON "OpportunitySkill"("skillId");

-- CreateIndex
CREATE INDEX "Mission_opportunityId_idx" ON "Mission"("opportunityId");

-- CreateIndex
CREATE INDEX "Mission_managerId_idx" ON "Mission"("managerId");

-- CreateIndex
CREATE INDEX "Staffing_missionId_idx" ON "Staffing"("missionId");

-- CreateIndex
CREATE INDEX "Staffing_consultantId_idx" ON "Staffing"("consultantId");

-- CreateIndex
CREATE INDEX "Timesheet_status_idx" ON "Timesheet"("status");

-- CreateIndex
CREATE INDEX "Timesheet_approvedBy_idx" ON "Timesheet"("approvedBy");

-- CreateIndex
CREATE INDEX "TimesheetEntry_timesheetId_idx" ON "TimesheetEntry"("timesheetId");

-- CreateIndex
CREATE INDEX "TimesheetEntry_missionId_idx" ON "TimesheetEntry"("missionId");

-- AddForeignKey
ALTER TABLE "Consultant" ADD CONSTRAINT "Consultant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Staffing" ADD CONSTRAINT "Staffing_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Staffing" ADD CONSTRAINT "Staffing_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "Consultant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Timesheet" ADD CONSTRAINT "Timesheet_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "Consultant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetEntry" ADD CONSTRAINT "TimesheetEntry_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Contraintes de valeurs (non exprimables dans schema.prisma) : la base refuse ce que l'app refuse déjà.
ALTER TABLE "ConsultantSkill"  ADD CONSTRAINT "ConsultantSkill_level_check"          CHECK ("level" BETWEEN 1 AND 5);
ALTER TABLE "OpportunitySkill" ADD CONSTRAINT "OpportunitySkill_levelRequired_check" CHECK ("levelRequired" BETWEEN 1 AND 5);
ALTER TABLE "OpportunitySkill" ADD CONSTRAINT "OpportunitySkill_headcount_check"     CHECK ("headcount" >= 1);
ALTER TABLE "Opportunity"      ADD CONSTRAINT "Opportunity_probability_check"        CHECK ("probability" BETWEEN 0 AND 100);
ALTER TABLE "Opportunity"      ADD CONSTRAINT "Opportunity_amount_check"             CHECK ("estimatedAmount" >= 0);
ALTER TABLE "Opportunity"      ADD CONSTRAINT "Opportunity_duration_check"           CHECK ("durationMonths" >= 1);
ALTER TABLE "Mission"          ADD CONSTRAINT "Mission_dates_check"                  CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "Mission"          ADD CONSTRAINT "Mission_budget_check"                 CHECK ("budget" >= 0);
ALTER TABLE "Staffing"         ADD CONSTRAINT "Staffing_allocation_check"            CHECK ("allocation" BETWEEN 1 AND 100);
ALTER TABLE "Staffing"         ADD CONSTRAINT "Staffing_dates_check"                 CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "Staffing"         ADD CONSTRAINT "Staffing_dailyRate_check"             CHECK ("dailyRate" >= 0);
ALTER TABLE "Consultant"       ADD CONSTRAINT "Consultant_dailyRate_check"           CHECK ("dailyRate" >= 0);
ALTER TABLE "Experience"       ADD CONSTRAINT "Experience_dates_check"               CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "TimesheetEntry"   ADD CONSTRAINT "TimesheetEntry_hours_check"           CHECK ("hours" > 0 AND "hours" <= 24);
