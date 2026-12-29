import test from "node:test";
import assert from "node:assert/strict";
import { getCurrencyStats } from "../src/db/currency-repository.js";

test("currency statistics summarize wins, earnings, spending, and activity globally by member", async () => {
  let query;
  const rows = [
    { type: "guess_win", _count: { _all: 5 }, _sum: { amount: 125 } },
    { type: "guess_win_play", _count: { _all: 3 }, _sum: { amount: 0 } },
    { type: "guess_reward", _count: { _all: 1 }, _sum: { amount: 25 } },
    { type: "guess_loss", _count: { _all: 2 }, _sum: { amount: 0 } },
    { type: "rps_win", _count: { _all: 4 }, _sum: { amount: 0 } },
    { type: "rps_loss", _count: { _all: 3 }, _sum: { amount: 0 } },
    { type: "rps_tie", _count: { _all: 1 }, _sum: { amount: 0 } },
    { type: "daily", _count: { _all: 2 }, _sum: { amount: 200 } },
    { type: "work", _count: { _all: 4 }, _sum: { amount: 320 } },
    { type: "work_shift", _count: { _all: 2 }, _sum: { amount: 240 } },
    { type: "scavenge", _count: { _all: 1 }, _sum: { amount: 55 } },
    { type: "shop_purchase", _count: { _all: 2 }, _sum: { amount: -450 } },
    { type: "mine_play", _count: { _all: 2 }, _sum: { amount: 0 } },
    { type: "pick3_play", _count: { _all: 1 }, _sum: { amount: 0 } },
    { type: "weekly_streak_gem", currency: "gems", _count: { _all: 7 }, _sum: { amount: 7 } },
    { type: "shop_purchase", currency: "gems", _count: { _all: 1 }, _sum: { amount: -1 } }
  ];
  const prisma = {
    currencyTransaction: {
      async groupBy(args) {
        query = args;
        return rows.filter((row) => (row.currency ?? "coins") === args.where.currency);
      }
    }
  };

  assert.deepEqual(await getCurrencyStats(prisma, "guild-1", "user-1"), {
    lifetimeEarned: 965,
    lifetimeSpent: 450,
    gameWins: 12,
    blackjackWins: 0,
    blackjackLosses: 0,
    blackjackTies: 0,
    guessWins: 8,
    guessLosses: 2,
    rpsWins: 4,
    rpsLosses: 3,
    rpsTies: 1,
    vaultWins: 0,
    vaultLosses: 0,
    gameLosses: 5,
    gameTies: 1,
    minePlays: 2,
    pick3Plays: 1,
    gamesPlayed: 21,
    dailyClaims: 2,
    workShifts: 6,
    scavenges: 1,
    itemsPurchased: 2
  });
  assert.deepEqual(query.where, { guildId: "__avero_global__", userId: "user-1", currency: "coins" });
  assert.deepEqual(query.by, ["type"]);
});

test("blackjack outcomes are included in lifetime game statistics", async () => {
  const prisma = { currencyTransaction: { groupBy: async () => [
    { type: "blackjack_win", _count: { _all: 3 }, _sum: { amount: 0 } },
    { type: "blackjack_loss", _count: { _all: 2 }, _sum: { amount: 0 } },
    { type: "blackjack_tie", _count: { _all: 1 }, _sum: { amount: 0 } }
  ] } };
  const stats = await getCurrencyStats(prisma, "guild-1", "user-1");
  assert.equal(stats.blackjackWins, 3);
  assert.equal(stats.blackjackLosses, 2);
  assert.equal(stats.blackjackTies, 1);
  assert.equal(stats.gameWins, 3);
  assert.equal(stats.gameLosses, 2);
  assert.equal(stats.gameTies, 1);
  assert.equal(stats.gamesPlayed, 6);
});
