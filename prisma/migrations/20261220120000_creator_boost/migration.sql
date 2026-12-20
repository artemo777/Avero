ALTER TABLE "GuildSettings" ADD COLUMN "creatorBoostSettings" JSONB NOT NULL DEFAULT '{"enabled":true,"applicationChannelId":null,"showcaseChannelId":null,"reviewerRoleIds":[]}'::jsonb;

CREATE TABLE "CreatorApplication" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "profileUrl" TEXT NOT NULL,
  "about" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "applicationChannelId" TEXT,
  "applicationMessageId" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorApplication_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CreatorApplication_guildId_userId_status_idx" ON "CreatorApplication"("guildId", "userId", "status");
CREATE INDEX "CreatorApplication_guildId_status_createdAt_idx" ON "CreatorApplication"("guildId", "status", "createdAt");

CREATE TABLE "CreatorVideo" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "videoUrl" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreatorVideo_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorVideo_guildId_videoUrl_key" ON "CreatorVideo"("guildId", "videoUrl");
CREATE INDEX "CreatorVideo_guildId_userId_createdAt_idx" ON "CreatorVideo"("guildId", "userId", "createdAt");
