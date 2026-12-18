-- CreateEnum
CREATE TYPE "PostingStatus" AS ENUM ('NEW', 'FILTERED', 'ENRICHED', 'DUPLICATE', 'FAILED');

-- CreateEnum
CREATE TYPE "PosterType" AS ENUM ('END_CLIENT', 'IT_SERVICES', 'RECRUITMENT_AGENCY', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "SignalStatus" AS ENUM ('OPEN', 'CONVERTED', 'DISMISSED', 'SNOOZED', 'WATCHED');

-- CreateEnum
CREATE TYPE "SignalKind" AS ENUM ('END_CLIENT', 'INTERMEDIARY');

-- CreateTable
CREATE TABLE "WatchQuery" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "keywords" TEXT NOT NULL,
    "location" TEXT,
    "contractTypes" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WatchQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobPosting" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "companyRaw" TEXT,
    "location" TEXT,
    "contractType" TEXT,
    "publishedAt" TIMESTAMP(3),
    "description" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "status" "PostingStatus" NOT NULL DEFAULT 'NEW',
    "duplicateOfId" TEXT,
    "posterType" "PosterType",
    "enrichment" JSONB,
    "model" TEXT,
    "promptVersion" TEXT,
    "signalId" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobPosting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketSignal" (
    "id" TEXT NOT NULL,
    "companyKey" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "siren" TEXT,
    "sirenConfidence" TEXT,
    "accountId" TEXT,
    "kind" "SignalKind" NOT NULL,
    "score" INTEGER NOT NULL,
    "scoreBreakdown" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "summaryEvidence" TEXT,
    "endClients" TEXT[],
    "status" "SignalStatus" NOT NULL DEFAULT 'OPEN',
    "dismissReason" TEXT,
    "dismissedById" TEXT,
    "dismissedAt" TIMESTAMP(3),
    "snoozedUntil" TIMESTAMP(3),
    "opportunityId" TEXT,
    "convertedById" TEXT,
    "convertedAt" TIMESTAMP(3),
    "model" TEXT,
    "promptVersion" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketSignal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobPosting_contentHash_idx" ON "JobPosting"("contentHash");

-- CreateIndex
CREATE INDEX "JobPosting_signalId_idx" ON "JobPosting"("signalId");

-- CreateIndex
CREATE INDEX "JobPosting_status_publishedAt_idx" ON "JobPosting"("status", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "JobPosting_source_externalId_key" ON "JobPosting"("source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketSignal_opportunityId_key" ON "MarketSignal"("opportunityId");

-- CreateIndex
CREATE INDEX "MarketSignal_status_score_idx" ON "MarketSignal"("status", "score");

-- CreateIndex
CREATE UNIQUE INDEX "MarketSignal_companyKey_kind_key" ON "MarketSignal"("companyKey", "kind");

-- AddForeignKey
ALTER TABLE "JobPosting" ADD CONSTRAINT "JobPosting_duplicateOfId_fkey" FOREIGN KEY ("duplicateOfId") REFERENCES "JobPosting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobPosting" ADD CONSTRAINT "JobPosting_signalId_fkey" FOREIGN KEY ("signalId") REFERENCES "MarketSignal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_dismissedById_fkey" FOREIGN KEY ("dismissedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_convertedById_fkey" FOREIGN KEY ("convertedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Hand-written value constraints
ALTER TABLE "JobPosting" ADD CONSTRAINT "JobPosting_source_check" CHECK ("source" IN ('france_travail', 'adzuna'));
ALTER TABLE "JobPosting" ADD CONSTRAINT "JobPosting_duplicate_check" CHECK ("duplicateOfId" IS NULL OR "status" = 'DUPLICATE');
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_score_check" CHECK ("score" BETWEEN 0 AND 100);
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_siren_check" CHECK ("siren" IS NULL OR "siren" ~ '^[0-9]{9}$');
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_converted_check" CHECK (("status" = 'CONVERTED') = ("convertedAt" IS NOT NULL));
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_dismissed_check" CHECK ("status" <> 'DISMISSED' OR "dismissReason" IS NOT NULL);
ALTER TABLE "MarketSignal" ADD CONSTRAINT "MarketSignal_snoozed_check" CHECK ("status" <> 'SNOOZED' OR "snoozedUntil" IS NOT NULL);
