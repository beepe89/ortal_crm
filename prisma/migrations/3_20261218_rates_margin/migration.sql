-- WO-005 (spec F3): dual daily rates, employee daily cost, fixed-price missions and milestones.
-- Renames keep existing values: Staffing.dailyRate -> sellRate, Consultant.dailyRate -> targetRate.

-- CreateEnum
CREATE TYPE "BillingType" AS ENUM ('TIME_AND_MATERIALS', 'FIXED_PRICE');

-- CreateEnum
CREATE TYPE "MilestoneStatus" AS ENUM ('PLANNED', 'INVOICED', 'CANCELLED');

-- Renames (values kept)
ALTER TABLE "Staffing" RENAME COLUMN "dailyRate" TO "sellRate";
ALTER TABLE "Consultant" RENAME COLUMN "dailyRate" TO "targetRate";
ALTER TABLE "Staffing" RENAME CONSTRAINT "Staffing_dailyRate_check" TO "Staffing_sellRate_check";
ALTER TABLE "Consultant" RENAME CONSTRAINT "Consultant_dailyRate_check" TO "Consultant_targetRate_check";

-- New columns
ALTER TABLE "Staffing" ADD COLUMN "consultantRate" DECIMAL(10,2);
ALTER TABLE "Consultant" ADD COLUMN "dailyCost" DECIMAL(10,2);
ALTER TABLE "Mission" ADD COLUMN "billingType" "BillingType" NOT NULL DEFAULT 'TIME_AND_MATERIALS',
ADD COLUMN "fixedAmount" DECIMAL(12,2);

-- CreateTable
CREATE TABLE "BillingMilestone" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "MilestoneStatus" NOT NULL DEFAULT 'PLANNED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingMilestone_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillingMilestone_missionId_dueDate_idx" ON "BillingMilestone"("missionId", "dueDate");

-- AddForeignKey
ALTER TABLE "BillingMilestone" ADD CONSTRAINT "BillingMilestone_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written value constraints: rates and amounts > 0 when set (spec F3).
-- A rate of 0 was allowed before (CHECK >= 0); it meant "not set", so it becomes NULL.
UPDATE "Staffing" SET "sellRate" = NULL WHERE "sellRate" = 0;
UPDATE "Consultant" SET "targetRate" = NULL WHERE "targetRate" = 0;
ALTER TABLE "Staffing" DROP CONSTRAINT "Staffing_sellRate_check";
ALTER TABLE "Consultant" DROP CONSTRAINT "Consultant_targetRate_check";
ALTER TABLE "Staffing" ADD CONSTRAINT "Staffing_sellRate_check" CHECK ("sellRate" IS NULL OR "sellRate" > 0);
ALTER TABLE "Staffing" ADD CONSTRAINT "Staffing_consultantRate_check" CHECK ("consultantRate" IS NULL OR "consultantRate" > 0);
ALTER TABLE "Consultant" ADD CONSTRAINT "Consultant_targetRate_check" CHECK ("targetRate" IS NULL OR "targetRate" > 0);
ALTER TABLE "Consultant" ADD CONSTRAINT "Consultant_dailyCost_check" CHECK ("dailyCost" IS NULL OR "dailyCost" > 0);
ALTER TABLE "Mission" ADD CONSTRAINT "Mission_fixedAmount_check" CHECK ("fixedAmount" IS NULL OR "fixedAmount" > 0);
ALTER TABLE "BillingMilestone" ADD CONSTRAINT "BillingMilestone_amount_check" CHECK ("amount" > 0);
ALTER TABLE "BillingMilestone" ADD CONSTRAINT "BillingMilestone_label_check" CHECK (length(trim("label")) > 0);
