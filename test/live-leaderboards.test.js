import test from "node:test";
import assert from "node:assert/strict";
import { getLivePeriod } from "../src/bot/live-leaderboards.js";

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
