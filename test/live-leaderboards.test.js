import test from "node:test";
import assert from "node:assert/strict";
import { getLivePeriod, recordLiveMessage } from "../src/bot/live-leaderboards.js";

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

test("live message tracking uses one atomic array transaction for receipt and both periods", async () => {
  const submitted = [];
  const prisma = {
    activityMessageReceipt: {
      create(args) { submitted.push(["receipt", args]); return Promise.resolve({ id: "receipt" }); }
    },
    activityStat: {
      upsert(args) { submitted.push(["stat", args]); return Promise.resolve({ id: args.create.id }); }
    },
    async $transaction(operations) {
      assert.equal(operations.length, 3);
      await Promise.all(operations);
    }
  };
  const message = {
    id: "123456789012345678",
    guildId: "223456789012345678",
    author: { id: "323456789012345678", bot: false }
  };
  assert.equal(await recordLiveMessage(message, prisma), true);
  assert.equal(submitted.filter(([kind]) => kind === "receipt").length, 1);
  assert.equal(submitted.filter(([kind]) => kind === "stat").length, 2);
  assert.deepEqual(submitted.filter(([kind]) => kind === "stat").map(([, args]) => args.create.periodType).sort(), ["daily", "weekly"]);
});

test("live message tracking ignores duplicate receipt IDs", async () => {
  const prisma = {
    activityMessageReceipt: {
      create() { const error = new Error("duplicate"); error.code = "P2002"; throw error; }
    },
    activityStat: { upsert() { throw new Error("must not update stats for duplicate messages"); } },
    async $transaction() { throw new Error("duplicate receipt should fail transaction"); }
  };
  const message = {
    id: "123456789012345678",
    guildId: "223456789012345678",
    author: { id: "323456789012345678", bot: false }
  };
  assert.equal(await recordLiveMessage(message, prisma), false);
});
