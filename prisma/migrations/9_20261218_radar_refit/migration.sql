-- F6 (WO-011): heat components (0..1) when a lead file is created, used as features by the monthly weight refit.
ALTER TABLE "LeadFile" ADD COLUMN "heatValuesAtCreation" JSONB;
