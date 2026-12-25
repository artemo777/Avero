ALTER TABLE "GuildSettings" ADD COLUMN "introSettings" JSONB NOT NULL DEFAULT '{}'::jsonb;
