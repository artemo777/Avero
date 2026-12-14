import test from "node:test";
import assert from "node:assert/strict";
import {
  ACHIEVEMENT_BADGES, getUnlockedAchievementBadges, syncAchievementBadges
} from "../src/bot/achievement-badges.js";

test("the achievement collection contains 25 distinct purpose-based badges", () => {
  assert.equal(ACHIEVEMENT_BADGES.length, 25);
  assert.equal(new Set(ACHIEVEMENT_BADGES.map((badge) => badge.id)).size, 25);
  assert.ok(ACHIEVEMENT_BADGES.every((badge) => badge.name && badge.description && badge.emoji && badge.colors.length === 2));
});

test("achievement badge unlocks follow the matching milestone thresholds", () => {
  const unlocked = getUnlockedAchievementBadges({
    workShifts: 10, scavenges: 1, gamesPlayed: 10, gameWins: 5,
    ownedCount: 1, completedSets: 0, lifetimeEarned: 1000, lifetimeSpent: 0,
    dailyClaims: 1, dailyStreak: 7, vaultWins: 0, rpsWins: 0, guessWins: 0
  });
  const ids = new Set(unlocked.map((badge) => badge.id));
  assert.ok(ids.has("badge_first_shift"));
  assert.ok(ids.has("badge_steady_hands"));
  assert.ok(ids.has("badge_first_expedition"));
  assert.ok(ids.has("badge_regular"));
  assert.ok(ids.has("badge_duelist"));
  assert.ok(ids.has("badge_first_find"));
  assert.ok(ids.has("badge_coin_maker"));
  assert.ok(ids.has("badge_first_daily"));
  assert.ok(ids.has("badge_week_streak"));
  assert.equal(ids.has("badge_champion"), false);
});

test("achievement badge sync persists only the earned badges as MemberTitle records", async () => {
  const writes = [];
  const prisma = {
    $transaction: async (callback) => callback({
      memberTitle: { upsert: async (args) => { writes.push(args); return args.create; } }
    })
  };
  const unlocked = await syncAchievementBadges(prisma, "user-1", { workShifts: 1 });
  assert.deepEqual(unlocked.map((badge) => badge.id), ["badge_first_shift"]);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].where.guildId_userId_titleId, {
    guildId: "__avero_global__", userId: "user-1", titleId: "badge_first_shift"
  });
  assert.equal(writes[0].create.source, "achievement_badge");
});
