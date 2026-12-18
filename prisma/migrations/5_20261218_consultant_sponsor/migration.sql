-- Ortal sponsor ("parrain") of a consultant: any staff account. Optional; cleared if the account is deleted.
ALTER TABLE "Consultant" ADD COLUMN "sponsorUserId" TEXT;
ALTER TABLE "Consultant" ADD CONSTRAINT "Consultant_sponsorUserId_fkey" FOREIGN KEY ("sponsorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Consultant_sponsorUserId_idx" ON "Consultant"("sponsorUserId");
