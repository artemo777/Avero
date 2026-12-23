import test from "node:test";
import assert from "node:assert/strict";
import {
  getLivePeriod, recordLiveMessage, recordLiveMessagesBatch, recoverLiveVoiceSessions, withSqliteWriteRetry
} from "../src/bot/live-leaderboards.js";

test("daily live leaderboard periods roll every 24 hours from UTC epoch", () => {
  const start = Date.UTC(2026, 11, 14);
  const before = getLivePeriod(start + 1234, "daily");
  assert.equal(before.start.getTime(), start);
  assert.equal(before.end.getTime(), start + 24 * 60 * 60 * 1000);
  assert.equal(before.remainingMs, 24 * 60 * 60 * 1000 - 1234);
});

test("weekly live leaderboard periods roll every seven days from Monday 00:00 UTC", () => {
  const day = 24 * 60 * 60 * 1000;
  const week = 7 * day;
  const mondayAnchor = 4 * day;
  const value = getLivePeriod(mondayAnchor + week * 3 + 50, "weekly");
  assert.equal(value.start.getTime(), mondayAnchor + week * 3);
  assert.equal(value.end.getTime(), mondayAnchor + week * 4);
  assert.equal(value.remainingMs, week - 50);
});

test("unknown period types are rejected", () => {
  assert.throws(() => getLivePeriod(Date.now(), "monthly"), /Unknown live leaderboard period/);
});

function createPrisma(existingIds = []) {
  const submitted = { receipts: [], stats: [] };
  const tx = {
    activityMessageReceipt: {
      async findMany() { return existingIds.map((messageId) => ({ messageId })); },
      async createMany(args) {
        submitted.receipts.push(...args.data);
        return { count: args.data.length };
      }
    },
    activityStat: {
      async upsert(args) { submitted.stats.push(args); return { id: args.create.id }; }
    }
  };
  return {
    submitted,
    async $transaction(callback) { return callback(tx); }
  };
}

function message(id, userId = "323456789012345678") {
  return {
    id,
    guildId: "223456789012345678",
    author: { id: userId, bot: false }
  };
}

test("single live message receipt and daily/weekly counters are atomic", async () => {
  const prisma = createPrisma();
  assert.equal(await recordLiveMessage(message("123456789012345678"), prisma), true);
  assert.equal(prisma.submitted.receipts.length, 1);
  assert.equal(prisma.submitted.stats.length, 2);
  assert.deepEqual(prisma.submitted.stats.map((args) => args.create.periodType).sort(), ["daily", "weekly"]);
});

test("batched live messages aggregate counter writes by member and period", async () => {
  const prisma = createPrisma();
  const messages = [
    message("m1"),
    message("m2"),
    message("m3", "423456789012345678")
  ];
  assert.equal(await recordLiveMessagesBatch(messages, prisma), 3);
  assert.equal(prisma.submitted.receipts.length, 3);
  assert.equal(prisma.submitted.stats.length, 4);
  assert.deepEqual(
    prisma.submitted.stats.map((args) => args.update.messages.increment).sort((a, b) => a - b),
    [1, 1, 2, 2]
  );
});

test("duplicate receipt IDs are excluded before leaderboard counters are incremented", async () => {
  const duplicate = "123456789012345678";
  const prisma = createPrisma([duplicate]);
  assert.equal(await recordLiveMessagesBatch([message(duplicate)], prisma), 0);
  assert.equal(prisma.submitted.receipts.length, 0);
  assert.equal(prisma.submitted.stats.length, 0);
});

test("voice settlement batches many active members into one transaction", async () => {
  const start = Date.UTC(2026, 11, 20, 12, 0, 0);
  const now = start + 10_000;
  const stats = [];
  const updated = [];
  let transactions = 0;
  const prisma = {
    async $transaction(callback) {
      transactions += 1;
      return callback({
        activityStat: {
          async upsert(args) { stats.push(args); return {}; }
        },
        activityVoiceSession: {
          async updateMany(args) { updated.push(args); return { count: 1 }; }
        }
      });
    }
  };
  const sessions = ["u1", "u2", "u3"].map((userId) => ({
    id: "g:" + userId, guildId: "g", userId,
    lastSettledAt: new Date(start)
  }));
  const { settleVoiceSessionsBatch } = await import("../src/bot/live-leaderboards.js");
  assert.equal(await settleVoiceSessionsBatch(prisma, sessions, now), 3);
  assert.equal(transactions, 1);
  assert.equal(stats.length, 6);
  assert.equal(updated.length, 3);
  assert.ok(stats.every((args) => args.update.voiceSeconds.increment === 10));
});

test("voice settlement retries safely when a committed transaction response times out", async () => {
  const start = Date.UTC(2026, 11, 20, 12, 0, 0);
  const now = start + 10_000;
  let storedCursor = new Date(start);
  let attempts = 0;
  const stats = [];
  const prisma = {
    async $transaction(callback) {
      attempts += 1;
      const result = await callback({
        activityVoiceSession: {
          async updateMany({ where, data }) {
            if (storedCursor.getTime() !== where.lastSettledAt.getTime()) return { count: 0 };
            storedCursor = data.lastSettledAt;
            return { count: 1 };
          }
        },
        activityStat: {
          async upsert(args) { stats.push(args); return {}; }
        }
      });
      if (attempts === 1) throw new Error("Socket timeout after commit");
      return result;
    }
  };
  const session = {
    id: "g:u1", guildId: "g", userId: "u1",
    lastSettledAt: new Date(start)
  };
  const { settleVoiceSessionsBatch } = await import("../src/bot/live-leaderboards.js");
  assert.equal(await settleVoiceSessionsBatch(prisma, [session], now), 1);
  assert.equal(attempts, 2);
  assert.equal(stats.length, 2);
  assert.equal(storedCursor.getTime(), now);
});


test("startup voice recovery deletes stale sessions and bulk-inserts bounded batches", async () => {
  const batches = [];
  let deleted = 0;
  const states = Array.from({ length: 501 }, (_, index) => ({
    id: "user-" + index,
    channelId: "voice-" + (index % 3),
    member: { user: { bot: false } },
    channel: { isVoiceBased: () => true }
  }));
  const guilds = [{
    id: "guild-1",
    voiceStates: { cache: { values: () => states.values() } }
  }];
  const prisma = {
    activityVoiceSession: {
      async deleteMany() { deleted += 1; return { count: 0 }; },
      async createMany(args) {
        assert.equal(Object.hasOwn(args, "skipDuplicates"), false);
        batches.push(args.data);
        return { count: args.data.length };
      }
    }
  };
  assert.equal(await recoverLiveVoiceSessions(prisma, guilds, { info() {} }), 501);
  assert.equal(deleted, 1);
  assert.deepEqual(batches.map((batch) => batch.length), [500, 1]);
  assert.ok(batches.flat().every((row) => row.guildId === "guild-1" && row.lastSettledAt instanceof Date));
});


test("SQLite retry helper retries transient lock errors but not unique-constraint errors", async () => {
  let transientAttempts = 0;
  const result = await withSqliteWriteRetry(async () => {
    transientAttempts += 1;
    if (transientAttempts < 3) throw new Error("database is locked");
    return "ok";
  }, { baseDelayMs: 1 });
  assert.equal(result, "ok");
  assert.equal(transientAttempts, 3);

  let uniqueAttempts = 0;
  await assert.rejects(() => withSqliteWriteRetry(async () => {
    uniqueAttempts += 1;
    const error = new Error("Unique constraint failed");
    error.code = "P2002";
    throw error;
  }, { baseDelayMs: 1 }), /Unique constraint failed/);
  assert.equal(uniqueAttempts, 1);
});
