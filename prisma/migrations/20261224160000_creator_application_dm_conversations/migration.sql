ALTER TABLE "CreatorApplication" ADD COLUMN "conversationThreadId" TEXT;
ALTER TABLE "CreatorApplication" ADD COLUMN "conversationStatus" TEXT NOT NULL DEFAULT 'not_started';
ALTER TABLE "CreatorApplication" ADD COLUMN "conversationStartedAt" TIMESTAMP(3);
ALTER TABLE "CreatorApplication" ADD COLUMN "conversationClosedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "CreatorApplication_conversationThreadId_key" ON "CreatorApplication"("conversationThreadId");
CREATE INDEX "CreatorApplication_userId_conversationStatus_idx" ON "CreatorApplication"("userId", "conversationStatus");
