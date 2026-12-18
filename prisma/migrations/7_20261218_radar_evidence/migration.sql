-- F6 radar (WO-008): evidence from public sources, typed facts, sources, do-not-contact list.
-- CreateEnum
CREATE TYPE "EvidenceSource" AS ENUM ('JOB_POSTING', 'BOAMP', 'TED', 'DECP', 'BODACC', 'PRESS', 'UPLOAD');

-- CreateEnum
CREATE TYPE "FactType" AS ENUM ('SAP_PRODUCT', 'PROJECT', 'PARTNER', 'CONTRACT', 'TRIGGER', 'HIRING');

-- CreateEnum
CREATE TYPE "ResolutionStatus" AS ENUM ('RESOLVED', 'PENDING', 'IGNORED');

-- CreateTable
CREATE TABLE "Evidence" (
    "id" TEXT NOT NULL,
    "source" "EvidenceSource" NOT NULL,
    "externalId" TEXT NOT NULL,
    "url" TEXT,
    "title" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "rawText" TEXT NOT NULL,
    "textHash" TEXT NOT NULL,
    "licence" TEXT NOT NULL,
    "companyName" TEXT,
    "siren" TEXT,
    "candidateName" TEXT,
    "candidateSiren" TEXT,
    "candidateConfidence" TEXT,
    "accountId" TEXT,
    "resolution" "ResolutionStatus" NOT NULL DEFAULT 'PENDING',
    "resolvedById" TEXT,
    "jobPostingId" TEXT,
    "enrichedAt" TIMESTAMP(3),
    "model" TEXT,
    "promptVersion" TEXT,
    "factsDropped" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fact" (
    "id" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "accountId" TEXT,
    "type" "FactType" NOT NULL,
    "data" JSONB NOT NULL,
    "quote" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Fact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RadarSource" (
    "id" TEXT NOT NULL,
    "kind" "EvidenceSource" NOT NULL,
    "label" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lastCount" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RadarSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoNotContact" (
    "id" TEXT NOT NULL,
    "email" TEXT,
    "domain" TEXT,
    "siren" TEXT,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoNotContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Evidence_jobPostingId_key" ON "Evidence"("jobPostingId");

-- CreateIndex
CREATE INDEX "Evidence_accountId_publishedAt_idx" ON "Evidence"("accountId", "publishedAt");

-- CreateIndex
CREATE INDEX "Evidence_resolution_idx" ON "Evidence"("resolution");

-- CreateIndex
CREATE INDEX "Evidence_siren_idx" ON "Evidence"("siren");

-- CreateIndex
CREATE UNIQUE INDEX "Evidence_source_externalId_key" ON "Evidence"("source", "externalId");

-- CreateIndex
CREATE INDEX "Fact_accountId_type_idx" ON "Fact"("accountId", "type");

-- CreateIndex
CREATE INDEX "Fact_evidenceId_idx" ON "Fact"("evidenceId");

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_jobPostingId_fkey" FOREIGN KEY ("jobPostingId") REFERENCES "JobPosting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fact" ADD CONSTRAINT "Fact_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fact" ADD CONSTRAINT "Fact_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "Fact" ADD CONSTRAINT "Fact_confidence_check" CHECK ("confidence" >= 0 AND "confidence" <= 1);
