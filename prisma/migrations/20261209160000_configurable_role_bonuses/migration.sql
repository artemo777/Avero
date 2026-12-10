ALTER TABLE "GuildSettings"
ADD COLUMN "roleBonusRules" JSONB NOT NULL DEFAULT '[]'::jsonb;
