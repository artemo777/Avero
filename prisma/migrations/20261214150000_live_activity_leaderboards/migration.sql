CREATE TABLE "ActivityBoardSetting" (
  "guildId" TEXT NOT NULL,
  "dailyVoiceChannelId" TEXT,
  "dailyVoiceMessageId" TEXT,
  "dailyChatChannelId" TEXT,
  "dailyChatMessageId" TEXT,
  "weeklyVoiceChannelId" TEXT,
  "weeklyVoiceMessageId" TEXT,
  "weeklyVoiceChannelId" TEXT,
  "weeklyVoiceMessageId" TEXT,
  "weeklyChatChannelId" TEXT,
  "weeklyChatMessageId" TEXT,
  "rewardRules" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivityBoardSetting_pkey" PRIMARY KEY ("guildId")
);

CREATE TABLE "ActivityStat" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "periodType" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "messages" INTEGER NOT NULL DEFAULT 0,
  "voiceSeconds" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivityStat_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ActivityStat_guildId_userId_periodType_periodKey_key"
  ON "ActivityStat"("guildId", "userId", "periodType", "periodKey");
CREATE INDEX "ActivityStat_guildId_periodType_periodKey_idx"
  ON "ActivityStat"("guildId", "periodType", "periodKey");

CREATE TABLE "ActivityMessageReceipt" (
  "messageId" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityMessageReceipt_pkey" PRIMARY KEY ("messageId")
);
CREATE INDEX "ActivityMessageReceipt_createdAt_idx" ON "ActivityMessageReceipt"("createdAt");

CREATE TABLE "ActivityVoiceSession" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "lastSettledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityVoiceSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ActivityVoiceSession_guildId_userId_key"
  ON "ActivityVoiceSession"("guildId", "userId");

CREATE TABLE "ActivityRewardClaim" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "periodType" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "metric" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "userId" TEXT NOT NULL,
  "roleId" TEXT,
  "coins" INTEGER NOT NULL DEFAULT 0,
  "gems" INTEGER NOT NULL DEFAULT 0,
  "currencyGranted" BOOLEAN NOT NULL DEFAULT false,
  "roleGranted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivityRewardClaim_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ActivityRewardClaim_guildId_periodType_periodKey_metric_position_key"
  ON "ActivityRewardClaim"("guildId", "periodType", "periodKey", "metric", "position");
CREATE INDEX "ActivityRewardClaim_guildId_periodType_periodKey_idx"
  ON "ActivityRewardClaim"("guildId", "periodType", "periodKey");
