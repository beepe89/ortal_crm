-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('PROSPECT', 'CLIENT', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ContactRole" AS ENUM ('DECISION_MAKER', 'BUYER', 'BUSINESS_SPONSOR', 'CLIENT_PM', 'KEY_USER', 'OTHER');

-- CreateEnum
CREATE TYPE "SponsorshipType" AS ENUM ('APPORTEUR', 'MENTOR', 'AUTRE');



-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "AccountStatus" NOT NULL DEFAULT 'PROSPECT',
    "sector" TEXT,
    "siren" TEXT,
    "website" TEXT,
    "city" TEXT,
    "notes" TEXT,
    "ownerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- Reprise des données : le champ texte « client » devient un compte.
-- Un compte par nom distinct (insensible à la casse et aux espaces de bord).
ALTER TABLE "Opportunity" ADD COLUMN "accountId" TEXT;
ALTER TABLE "Mission" ADD COLUMN "accountId" TEXT;

INSERT INTO "Account" ("id", "name", "status", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, MIN(name), 'PROSPECT', now(), now()
FROM (
  SELECT btrim("client") AS name FROM "Opportunity"
  UNION ALL
  SELECT btrim("client") FROM "Mission"
) c
WHERE name <> ''
GROUP BY lower(name);

UPDATE "Opportunity" o SET "accountId" = a."id" FROM "Account" a WHERE lower(a."name") = lower(btrim(o."client"));
UPDATE "Mission" m SET "accountId" = a."id" FROM "Account" a WHERE lower(a."name") = lower(btrim(m."client"));

-- Client vide (ne devrait pas exister) : rattachement à un compte à requalifier.
INSERT INTO "Account" ("id", "name", "status", "notes", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Client non renseigné', 'PROSPECT', 'Créé par la migration : à requalifier.', now(), now()
WHERE EXISTS (SELECT 1 FROM "Opportunity" WHERE "accountId" IS NULL)
   OR EXISTS (SELECT 1 FROM "Mission" WHERE "accountId" IS NULL);
UPDATE "Opportunity" SET "accountId" = (SELECT "id" FROM "Account" WHERE "name" = 'Client non renseigné' LIMIT 1) WHERE "accountId" IS NULL;
UPDATE "Mission" SET "accountId" = (SELECT "id" FROM "Account" WHERE "name" = 'Client non renseigné' LIMIT 1) WHERE "accountId" IS NULL;

-- Statut : client dès qu'il y a une mission ou une opportunité gagnée.
UPDATE "Account" a SET "status" = 'CLIENT'
WHERE EXISTS (SELECT 1 FROM "Mission" m WHERE m."accountId" = a."id")
   OR EXISTS (SELECT 1 FROM "Opportunity" o WHERE o."accountId" = a."id" AND o."stage" = 'WON');

ALTER TABLE "Opportunity" ALTER COLUMN "accountId" SET NOT NULL, DROP COLUMN "client";
ALTER TABLE "Mission" ALTER COLUMN "accountId" SET NOT NULL, DROP COLUMN "client";

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "jobTitle" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpportunityContact" (
    "opportunityId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "role" "ContactRole" NOT NULL,

    CONSTRAINT "OpportunityContact_pkey" PRIMARY KEY ("opportunityId","contactId")
);

-- CreateTable
CREATE TABLE "MissionContact" (
    "missionId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "role" "ContactRole" NOT NULL,

    CONSTRAINT "MissionContact_pkey" PRIMARY KEY ("missionId","contactId")
);

-- CreateTable
CREATE TABLE "ConsultantSponsorship" (
    "id" TEXT NOT NULL,
    "consultantId" TEXT NOT NULL,
    "sponsorId" TEXT NOT NULL,
    "type" "SponsorshipType" NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "sharePercent" DECIMAL(5,2),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultantSponsorship_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_siren_key" ON "Account"("siren");

-- CreateIndex
CREATE INDEX "Account_name_idx" ON "Account"("name");

-- CreateIndex
CREATE INDEX "Account_status_idx" ON "Account"("status");

-- CreateIndex
CREATE INDEX "Account_ownerId_idx" ON "Account"("ownerId");

-- CreateIndex
CREATE INDEX "Contact_accountId_idx" ON "Contact"("accountId");

-- CreateIndex
CREATE INDEX "OpportunityContact_contactId_idx" ON "OpportunityContact"("contactId");

-- CreateIndex
CREATE INDEX "MissionContact_contactId_idx" ON "MissionContact"("contactId");

-- CreateIndex
CREATE INDEX "ConsultantSponsorship_consultantId_idx" ON "ConsultantSponsorship"("consultantId");

-- CreateIndex
CREATE INDEX "ConsultantSponsorship_sponsorId_idx" ON "ConsultantSponsorship"("sponsorId");

-- CreateIndex
CREATE INDEX "Opportunity_accountId_idx" ON "Opportunity"("accountId");

-- CreateIndex
CREATE INDEX "Mission_accountId_idx" ON "Mission"("accountId");

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mission" ADD CONSTRAINT "Mission_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpportunityContact" ADD CONSTRAINT "OpportunityContact_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpportunityContact" ADD CONSTRAINT "OpportunityContact_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionContact" ADD CONSTRAINT "MissionContact_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionContact" ADD CONSTRAINT "MissionContact_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultantSponsorship" ADD CONSTRAINT "ConsultantSponsorship_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "Consultant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultantSponsorship" ADD CONSTRAINT "ConsultantSponsorship_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Consultant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Contraintes de valeurs
ALTER TABLE "Account" ADD CONSTRAINT "Account_name_check" CHECK (btrim("name") <> '');
ALTER TABLE "Account" ADD CONSTRAINT "Account_siren_check" CHECK ("siren" ~ '^[0-9]{9}$');
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_name_check" CHECK (btrim("lastName") <> '');
ALTER TABLE "ConsultantSponsorship" ADD CONSTRAINT "ConsultantSponsorship_self_check" CHECK ("sponsorId" <> "consultantId");
ALTER TABLE "ConsultantSponsorship" ADD CONSTRAINT "ConsultantSponsorship_dates_check" CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "ConsultantSponsorship" ADD CONSTRAINT "ConsultantSponsorship_share_check" CHECK ("sharePercent" > 0 AND "sharePercent" <= 100);

-- Un nom de compte unique, sans tenir compte de la casse ni des espaces de bord (évite « RetailCo » / « retailco »).
CREATE UNIQUE INDEX "Account_name_lower_key" ON "Account" (lower(btrim("name")));
