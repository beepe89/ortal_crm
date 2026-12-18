-- CreateEnum
CREATE TYPE "ContractType" AS ENUM ('EMPLOYEE', 'FREELANCE');

-- CreateEnum
CREATE TYPE "ComplianceDocType" AS ENUM ('URSSAF_VIGILANCE', 'REGISTRATION_PROOF', 'RC_PRO_INSURANCE', 'FRAMEWORK_CONTRACT', 'OTHER');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PENDING_REVIEW', 'APPLIED', 'DISCARDED', 'FAILED');

-- CreateEnum
CREATE TYPE "SkillProposalStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- AlterTable
ALTER TABLE "Consultant" ADD COLUMN     "contractType" "ContractType" NOT NULL DEFAULT 'FREELANCE';

-- CreateTable
CREATE TABLE "SkillAlias" (
    "id" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,

    CONSTRAINT "SkillAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoredFile" (
    "id" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleteAfter" TIMESTAMP(3),

    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierProfile" (
    "id" TEXT NOT NULL,
    "consultantId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "legalForm" TEXT,
    "siren" TEXT,
    "siret" TEXT,
    "vatNumber" TEXT,
    "address" TEXT,
    "paymentTermsDays" INTEGER,
    "contractStart" DATE,
    "contractEnd" DATE,
    "notes" TEXT,
    "sirenVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceDocument" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "type" "ComplianceDocType" NOT NULL,
    "label" TEXT,
    "issuedAt" DATE NOT NULL,
    "expiresAt" DATE,
    "fileId" TEXT NOT NULL,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComplianceDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileImport" (
    "id" TEXT NOT NULL,
    "consultantId" TEXT,
    "sourceType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "fileId" TEXT,
    "extracted" JSONB NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "status" "ImportStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "error" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),

    CONSTRAINT "ProfileImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkillProposal" (
    "id" TEXT NOT NULL,
    "consultantId" TEXT NOT NULL,
    "importId" TEXT,
    "name" TEXT NOT NULL,
    "suggestedLevel" INTEGER NOT NULL,
    "evidence" TEXT,
    "status" "SkillProposalStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "SkillProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SkillAlias_alias_key" ON "SkillAlias"("alias");

-- CreateIndex
CREATE INDEX "SkillAlias_skillId_idx" ON "SkillAlias"("skillId");

-- CreateIndex
CREATE INDEX "StoredFile_deleteAfter_idx" ON "StoredFile"("deleteAfter");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierProfile_consultantId_key" ON "SupplierProfile"("consultantId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierProfile_siren_key" ON "SupplierProfile"("siren");

-- CreateIndex
CREATE INDEX "ComplianceDocument_supplierId_idx" ON "ComplianceDocument"("supplierId");

-- CreateIndex
CREATE INDEX "ComplianceDocument_expiresAt_idx" ON "ComplianceDocument"("expiresAt");

-- CreateIndex
CREATE INDEX "ProfileImport_consultantId_idx" ON "ProfileImport"("consultantId");

-- CreateIndex
CREATE INDEX "SkillProposal_consultantId_status_idx" ON "SkillProposal"("consultantId", "status");

-- AddForeignKey
ALTER TABLE "SkillAlias" ADD CONSTRAINT "SkillAlias_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierProfile" ADD CONSTRAINT "SupplierProfile_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "Consultant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceDocument" ADD CONSTRAINT "ComplianceDocument_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "SupplierProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceDocument" ADD CONSTRAINT "ComplianceDocument_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceDocument" ADD CONSTRAINT "ComplianceDocument_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileImport" ADD CONSTRAINT "ProfileImport_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "Consultant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileImport" ADD CONSTRAINT "ProfileImport_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileImport" ADD CONSTRAINT "ProfileImport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillProposal" ADD CONSTRAINT "SkillProposal_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "Consultant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillProposal" ADD CONSTRAINT "SkillProposal_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ProfileImport"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Hand-written value constraints
ALTER TABLE "SupplierProfile" ADD CONSTRAINT "SupplierProfile_siren_check" CHECK ("siren" ~ '^[0-9]{9}$');
ALTER TABLE "SupplierProfile" ADD CONSTRAINT "SupplierProfile_siret_check" CHECK ("siret" ~ '^[0-9]{14}$');
ALTER TABLE "SupplierProfile" ADD CONSTRAINT "SupplierProfile_payment_check" CHECK ("paymentTermsDays" BETWEEN 0 AND 120);
ALTER TABLE "SupplierProfile" ADD CONSTRAINT "SupplierProfile_contract_dates_check" CHECK ("contractEnd" IS NULL OR "contractEnd" >= "contractStart");
ALTER TABLE "ComplianceDocument" ADD CONSTRAINT "ComplianceDocument_dates_check" CHECK ("expiresAt" IS NULL OR "expiresAt" >= "issuedAt");
ALTER TABLE "SkillProposal" ADD CONSTRAINT "SkillProposal_level_check" CHECK ("suggestedLevel" BETWEEN 1 AND 5);
ALTER TABLE "SkillAlias" ADD CONSTRAINT "SkillAlias_alias_check" CHECK ("alias" = lower("alias") AND btrim("alias") <> '');
