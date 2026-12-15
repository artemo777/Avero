CREATE TABLE "Pet" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "species" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "level" INTEGER NOT NULL DEFAULT 1,
  "xp" INTEGER NOT NULL DEFAULT 0,
  "hunger" INTEGER NOT NULL DEFAULT 80,
  "happiness" INTEGER NOT NULL DEFAULT 80,
  "energy" INTEGER NOT NULL DEFAULT 80,
  "equippedItems" JSONB NOT NULL DEFAULT '[]',
  "lastNeedsUpdateAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastFedAt" TIMESTAMP(3),
  "lastPlayedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Pet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Pet_guildId_userId_key" ON "Pet"("guildId", "userId");
CREATE INDEX "Pet_guildId_level_idx" ON "Pet"("guildId", "level");

CREATE TABLE "PetInventory" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PetInventory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PetInventory_guildId_userId_itemId_key" ON "PetInventory"("guildId", "userId", "itemId");
CREATE INDEX "PetInventory_guildId_userId_idx" ON "PetInventory"("guildId", "userId");

CREATE TABLE "PetTaskClaim" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "taskDate" TEXT NOT NULL,
  "reward" INTEGER NOT NULL,
  "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PetTaskClaim_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PetTaskClaim_guildId_userId_taskId_taskDate_key" ON "PetTaskClaim"("guildId", "userId", "taskId", "taskDate");
CREATE INDEX "PetTaskClaim_guildId_taskDate_idx" ON "PetTaskClaim"("guildId", "taskDate");

CREATE TABLE "CommandReminder" (
  "id" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "commandName" TEXT NOT NULL,
  "minuteOfDay" INTEGER NOT NULL,
  "utcOffsetMinutes" INTEGER NOT NULL DEFAULT 0,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastSentLocalDate" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CommandReminder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CommandReminder_guildId_userId_commandName_key" ON "CommandReminder"("guildId", "userId", "commandName");
CREATE INDEX "CommandReminder_enabled_minuteOfDay_idx" ON "CommandReminder"("enabled", "minuteOfDay");
