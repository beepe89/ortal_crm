-- WO-007: end client behind intermediary offers.
ALTER TYPE "PosterType" ADD VALUE 'PLATFORM';
ALTER TYPE "PosterType" ADD VALUE 'UMBRELLA';

CREATE TYPE "EndClientMethod" AS ENUM ('NAMED', 'SIBLING', 'DIRECT_MATCH', 'DIRECTORY', 'WEB');
CREATE TYPE "EndClientGuessStatus" AS ENUM ('PROPOSED', 'CONFIRMED', 'REJECTED');

ALTER TABLE "JobPosting" ADD COLUMN "missionKey" TEXT;
CREATE INDEX "JobPosting_missionKey_idx" ON "JobPosting"("missionKey");

CREATE TABLE "EndClientGuess" (
    "id" TEXT NOT NULL,
    "postingId" TEXT NOT NULL,
    "missionKey" TEXT,
    "companyName" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "siren" TEXT,
    "accountId" TEXT,
    "score" INTEGER NOT NULL,
    "method" "EndClientMethod" NOT NULL,
    "evidence" JSONB NOT NULL,
    "status" "EndClientGuessStatus" NOT NULL DEFAULT 'PROPOSED',
    "propagated" BOOLEAN NOT NULL DEFAULT false,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "convertedAt" TIMESTAMP(3),
    "opportunityId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EndClientGuess_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EndClientGuess_score_check" CHECK ("score" BETWEEN 0 AND 100)
);
CREATE UNIQUE INDEX "EndClientGuess_postingId_nameKey_key" ON "EndClientGuess"("postingId", "nameKey");
CREATE INDEX "EndClientGuess_missionKey_idx" ON "EndClientGuess"("missionKey");
CREATE INDEX "EndClientGuess_status_decidedAt_idx" ON "EndClientGuess"("status", "decidedAt");
ALTER TABLE "EndClientGuess" ADD CONSTRAINT "EndClientGuess_postingId_fkey" FOREIGN KEY ("postingId") REFERENCES "JobPosting"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EndClientGuess" ADD CONSTRAINT "EndClientGuess_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EndClientGuess" ADD CONSTRAINT "EndClientGuess_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EndClientGuess" ADD CONSTRAINT "EndClientGuess_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
