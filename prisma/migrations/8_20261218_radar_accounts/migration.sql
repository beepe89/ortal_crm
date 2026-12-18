-- F6 radar (WO-009): SAP picture and heat per account, versioned weights, watched accounts.
-- CreateEnum
CREATE TYPE "WeightsStatus" AS ENUM ('ACTIVE', 'PROPOSED', 'REJECTED', 'RETIRED');

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "companyCategory" TEXT,
ADD COLUMN     "heat" INTEGER,
ADD COLUMN     "heatBreakdown" JSONB,
ADD COLUMN     "heatHistory" JSONB,
ADD COLUMN     "pictureUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "sapPicture" JSONB;

-- CreateTable
CREATE TABLE "RadarWeights" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "weights" JSONB NOT NULL,
    "status" "WeightsStatus" NOT NULL DEFAULT 'PROPOSED',
    "sampleSize" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),
    "appliedById" TEXT,

    CONSTRAINT "RadarWeights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountWatch" (
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastNotifiedAt" TIMESTAMP(3),

    CONSTRAINT "AccountWatch_pkey" PRIMARY KEY ("userId","accountId")
);

-- CreateIndex
CREATE UNIQUE INDEX "RadarWeights_version_key" ON "RadarWeights"("version");

-- CreateIndex
CREATE INDEX "AccountWatch_accountId_idx" ON "AccountWatch"("accountId");

-- CreateIndex
CREATE INDEX "Account_heat_idx" ON "Account"("heat");

-- AddForeignKey
ALTER TABLE "AccountWatch" ADD CONSTRAINT "AccountWatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountWatch" ADD CONSTRAINT "AccountWatch_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "Account" ADD CONSTRAINT "Account_heat_check" CHECK ("heat" IS NULL OR ("heat" >= 0 AND "heat" <= 100));
INSERT INTO "RadarWeights" ("id", "version", "weights", "status", "notes", "appliedAt") VALUES ('radarweights_v1', 1, '{"need": 30, "timing": 25, "fit": 20, "access": 15, "momentum": 10}', 'ACTIVE', 'Poids par défaut (spec F6)', CURRENT_TIMESTAMP);
