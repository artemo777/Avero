import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient as PostgresClient } from "../generated/postgres-client/client.ts";
import { PrismaClient as SqliteClient } from "../generated/sqlite-client/client.ts";

const sourceUrl = process.env.DATABASE_URL?.trim();
if (!sourceUrl?.startsWith("postgres")) throw new Error("CI migration test requires a disposable PostgreSQL DATABASE_URL.");

const tempDir = await mkdtemp(path.join(os.tmpdir(), "avero-sqlite-migration-"));
const sqliteUrl = "file:" + path.join(tempDir, "avero.sqlite");
const postgres = new PostgresClient({ adapter: new PrismaPg({ connectionString: sourceUrl }) });
let sqlite;

try {
  await postgres.$connect();
  const suffix = randomUUID();
  const guildId = "migration-" + suffix;
  const userId = "migration-user-" + suffix;
  const now = new Date("2026-12-02T12:34:56.789Z");
  const binary = Buffer.from([0, 1, 2, 127, 128, 255]);
  const payload = { round: 3, choices: [1, 2, 3], nested: { ok: true } };

  const [profile, account, transaction, reaction, rule, session] = await postgres.$transaction([
    postgres.memberProfile.create({
      data: {
        guildId, userId, profileBannerImage: binary, profileBannerImageType: "image/png",
        profileShowcaseBadgeIds: ["badge-one", "badge-two"], createdAt: now
      }
    }),
    postgres.currencyAccount.create({
      data: { guildId, userId, balance: 12345, gemBalance: 17, createdAt: now, updatedAt: now }
    }),
    postgres.currencyTransaction.create({
      data: { guildId, userId, amount: 25, type: "migration_fixture", createdAt: now }
    }),
    postgres.autoReactionSetting.create({
      data: { guildId, enabled: true, ignoredChannelIds: ["channel-one", "channel-two"], createdAt: now, updatedAt: now }
    }),
    postgres.autoResponseRule.create({
      data: {
        guildId, name: "Migration fixture", trigger: "fixture", responseContent: "copied",
        randomResponses: ["first", "second"], allowedChannelIds: ["channel-one"],
        ignoredRoleIds: ["role-one"], createdAt: now, updatedAt: now
      }
    }),
    postgres.gameSession.create({
      data: { id: randomUUID(), guildId, userId, gameId: "migration_test", status: "active", payload, expiresAt: new Date(now.getTime() + 60_000), createdAt: now }
    })
  ]);

  const boardSetting = await postgres.activityBoardSetting.create({ data: { guildId } });
  const activityStat = await postgres.activityStat.create({
    data: { id: "activity:" + suffix, guildId, userId, periodType: "daily", periodKey: "1796212800000", messages: 7, voiceSeconds: 123 }
  });
  const messageReceipt = await postgres.activityMessageReceipt.create({
    data: { messageId: "message:" + suffix, guildId, userId, createdAt: now }
  });
  const voiceSession = await postgres.activityVoiceSession.create({
    data: { id: "voice:" + suffix, guildId, userId, channelId: "voice-channel:" + suffix, lastSettledAt: now }
  });
  const rewardClaim = await postgres.activityRewardClaim.create({
    data: { id: "claim:" + suffix, guildId, periodType: "daily", periodKey: "1796126400000", metric: "chat", position: 1, userId, coins: 25, gems: 2 }
  });

  const copy = spawnSync(process.execPath, ["scripts/migrate-postgres-to-sqlite.js", "--confirm"], {
    env: { ...process.env, SQLITE_DATABASE_URL: sqliteUrl },
    stdio: "inherit"
  });
  if (copy.error) throw copy.error;
  assert.equal(copy.status, 0, "PostgreSQL-to-SQLite copy utility must succeed");

  sqlite = new SqliteClient({ adapter: new PrismaBetterSqlite3({ url: sqliteUrl }) });
  await sqlite.$connect();

  const [copiedProfile, copiedAccount, copiedTransaction, copiedReaction, copiedRule, copiedSession, copiedBoardSetting, copiedActivityStat, copiedMessageReceipt, copiedVoiceSession, copiedRewardClaim] = await Promise.all([
    sqlite.memberProfile.findUnique({ where: { guildId_userId: { guildId, userId } } }),
    sqlite.currencyAccount.findUnique({ where: { guildId_userId: { guildId, userId } } }),
    sqlite.currencyTransaction.findFirst({ where: { id: transaction.id } }),
    sqlite.autoReactionSetting.findUnique({ where: { guildId } }),
    sqlite.autoResponseRule.findUnique({ where: { id: rule.id } }),
    sqlite.gameSession.findUnique({ where: { id: session.id } }),
    sqlite.activityBoardSetting.findUnique({ where: { guildId } }),
    sqlite.activityStat.findUnique({ where: { id: activityStat.id } }),
    sqlite.activityMessageReceipt.findUnique({ where: { messageId: messageReceipt.messageId } }),
    sqlite.activityVoiceSession.findUnique({ where: { id: voiceSession.id } }),
    sqlite.activityRewardClaim.findUnique({ where: { id: rewardClaim.id } })
  ]);

  assert.deepEqual(copiedProfile.profileShowcaseBadgeIds, ["badge-one", "badge-two"]);
  assert.deepEqual(Buffer.from(copiedProfile.profileBannerImage), binary);
  assert.equal(copiedProfile.profileBannerImageType, "image/png");
  assert.equal(copiedProfile.createdAt.getTime(), now.getTime());
  assert.equal(copiedAccount.balance, 12345);
  assert.equal(copiedAccount.gemBalance, 17);
  assert.equal(copiedTransaction.amount, 25);
  assert.deepEqual(copiedReaction.ignoredChannelIds, ["channel-one", "channel-two"]);
  assert.deepEqual(copiedRule.randomResponses, ["first", "second"]);
  assert.deepEqual(copiedRule.allowedChannelIds, ["channel-one"]);
  assert.deepEqual(copiedRule.ignoredRoleIds, ["role-one"]);
  assert.deepEqual(copiedSession.payload, payload);
  assert.equal(copiedSession.expiresAt.getTime(), now.getTime() + 60_000);
  assert.equal(copiedBoardSetting.guildId, guildId);
  assert.equal(copiedActivityStat.messages, 7);
  assert.equal(copiedActivityStat.voiceSeconds, 123);
  assert.equal(copiedMessageReceipt.userId, userId);
  assert.equal(copiedVoiceSession.channelId, voiceSession.channelId);
  assert.equal(copiedRewardClaim.coins, 25);
  assert.equal(copiedRewardClaim.gems, 2);

  console.info("[SQLite migration test] Binary data, JSON arrays, JSON payloads, timestamps, balances and ledger records round-tripped successfully.");
} finally {
  await Promise.allSettled([postgres.$disconnect(), sqlite?.$disconnect()]);
  await rm(tempDir, { recursive: true, force: true });
}
