-- WO-012: theme per user (null = app default) and app settings changed by an ADMIN.
-- Named 9_… (not 10_…) so that it sorts after 9_20261218_radar_refit: Prisma applies migrations in text order.
CREATE TYPE "Theme" AS ENUM ('CLAUDE', 'NOT_CLAUDE');
ALTER TABLE "User" ADD COLUMN "theme" "Theme";
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);
