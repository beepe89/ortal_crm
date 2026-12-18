-- Skill levels: 1..5 numbers become 4 named levels (Junior, Confirmé, Senior, Expert).
-- Mapping: 1 and 2 → 1 Junior, 3 → 2 Confirmé, 4 → 3 Senior, 5 → 4 Expert.
-- The old 1 and 2 are merged (both "less than 2 years" in the CV/offer reading); nothing else is lost.

ALTER TABLE "ConsultantSkill"  DROP CONSTRAINT "ConsultantSkill_level_check";
ALTER TABLE "OpportunitySkill" DROP CONSTRAINT "OpportunitySkill_levelRequired_check";
ALTER TABLE "SkillProposal"    DROP CONSTRAINT "SkillProposal_level_check";

UPDATE "ConsultantSkill"  SET "level"          = GREATEST(1, "level" - 1);
UPDATE "OpportunitySkill" SET "levelRequired"  = GREATEST(1, "levelRequired" - 1);
UPDATE "SkillProposal"    SET "suggestedLevel" = GREATEST(1, "suggestedLevel" - 1);

ALTER TABLE "ConsultantSkill"  ADD CONSTRAINT "ConsultantSkill_level_check"          CHECK ("level" BETWEEN 1 AND 4);
ALTER TABLE "OpportunitySkill" ADD CONSTRAINT "OpportunitySkill_levelRequired_check" CHECK ("levelRequired" BETWEEN 1 AND 4);
ALTER TABLE "SkillProposal"    ADD CONSTRAINT "SkillProposal_level_check"            CHECK ("suggestedLevel" BETWEEN 1 AND 4);
