ALTER TABLE "CreatorApplication" ADD COLUMN "inviteTrackingOptOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CreatorRewardGrant" ADD COLUMN "roleRevoked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CreatorRewardGrant" ADD COLUMN "coinsReversed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CreatorRewardGrant" ADD COLUMN "revokedAt" TIMESTAMP(3);
ALTER TABLE "CreatorRewardGrant" ADD COLUMN "revokedById" TEXT;
ALTER TABLE "CreatorVideo" ADD COLUMN "externalVideoId" TEXT;
ALTER TABLE "CreatorVideo" ADD COLUMN "autoDetected" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CreatorVideo" ADD COLUMN "viewCount" BIGINT;
ALTER TABLE "CreatorVideo" ADD COLUMN "likeCount" INTEGER;
ALTER TABLE "CreatorVideo" ADD COLUMN "commentCount" INTEGER;
ALTER TABLE "CreatorVideo" ADD COLUMN "shareCount" INTEGER;
ALTER TABLE "CreatorVideo" ADD COLUMN "metricsUpdatedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "CreatorVideo_guildId_platform_externalVideoId_key" ON "CreatorVideo"("guildId", "platform", "externalVideoId");

CREATE TABLE "CreatorInviteAttribution" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "inviterId" TEXT NOT NULL,
  "inviteCode" TEXT,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreatorInviteAttribution_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorInviteAttribution_guildId_userId_key" ON "CreatorInviteAttribution"("guildId", "userId");
CREATE INDEX "CreatorInviteAttribution_guildId_inviterId_joinedAt_idx" ON "CreatorInviteAttribution"("guildId", "inviterId", "joinedAt");

CREATE TABLE "CreatorRewardMilestone" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "metric" TEXT NOT NULL,
  "threshold" INTEGER NOT NULL,
  "roleId" TEXT,
  "coins" INTEGER NOT NULL DEFAULT 0,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorRewardMilestone_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorRewardMilestone_guildId_key_key" ON "CreatorRewardMilestone"("guildId", "key");
CREATE INDEX "CreatorRewardMilestone_guildId_enabled_idx" ON "CreatorRewardMilestone"("guildId", "enabled");

CREATE TABLE "CreatorRewardGrant" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "milestoneId" TEXT NOT NULL,
  "metricValue" INTEGER NOT NULL,
  "roleId" TEXT,
  "coins" INTEGER NOT NULL DEFAULT 0,
  "roleGranted" BOOLEAN NOT NULL DEFAULT false,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreatorRewardGrant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorRewardGrant_guildId_userId_milestoneId_key" ON "CreatorRewardGrant"("guildId", "userId", "milestoneId");
CREATE INDEX "CreatorRewardGrant_guildId_userId_grantedAt_idx" ON "CreatorRewardGrant"("guildId", "userId", "grantedAt");

CREATE TABLE "CreatorPlatformConnection" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "externalUserId" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "externalPlaylistId" TEXT,
  "accessTokenCiphertext" TEXT NOT NULL,
  "refreshTokenCiphertext" TEXT,
  "tokenExpiresAt" TIMESTAMP(3),
  "scopes" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastCheckedAt" TIMESTAMP(3),
  "lastExternalVideoId" TEXT,
  CONSTRAINT "CreatorPlatformConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorPlatformConnection_guildId_userId_platform_key" ON "CreatorPlatformConnection"("guildId", "userId", "platform");
CREATE UNIQUE INDEX "CreatorPlatformConnection_guildId_platform_externalUserId_key" ON "CreatorPlatformConnection"("guildId", "platform", "externalUserId");
CREATE INDEX "CreatorPlatformConnection_guildId_enabled_lastCheckedAt_idx" ON "CreatorPlatformConnection"("guildId", "enabled", "lastCheckedAt");

CREATE TABLE "CreatorOAuthState" (
  "id" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreatorOAuthState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorOAuthState_state_key" ON "CreatorOAuthState"("state");
CREATE INDEX "CreatorOAuthState_expiresAt_idx" ON "CreatorOAuthState"("expiresAt");
