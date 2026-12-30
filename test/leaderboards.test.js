import test from "node:test";
import assert from "node:assert/strict";
import { getLeaderboardEntries, renderLeaderboardPage, nextLeaderboardCategory } from "../src/bot/leaderboards.js";
import { leaderboardCommand } from "../src/bot/commands/leaderboard.js";

test("leaderboard command is registered with six supported categories", () => {
  assert.equal(leaderboardCommand.data.name, "leaderboard");
  assert.deepEqual(leaderboardCommand.data.options[0].choices.map((choice) => choice.value), [
    "money", "shifts", "played", "wins", "achievements", "pattern"
  ]);
});

test("richest leaderboard ranks global wallets by balance", async () => {
  let args;
  const rows = await getLeaderboardEntries({
    currencyAccount: { findMany: async (value) => { args = value; return [
      { userId: "member-2", balance: 900 }, { userId: "member-1", balance: 500 }
    ]; } }
  }, "money");
  assert.equal(args.where.guildId, "__avero_global__");
  assert.deepEqual(rows, [
    { userId: "member-2", score: 900 }, { userId: "member-1", score: 500 }
  ]);
});

test("shift leaderboard uses lifetime career shifts, including past careers", async () => {
  const rows = await getLeaderboardEntries({
    memberJob: { findMany: async () => [
      { userId: "member-1", careerShifts: 14 }, { userId: "member-2", careerShifts: 8 }
    ] }
  }, "shifts");
  assert.deepEqual(rows.map((row) => row.score), [14, 8]);
});

test("game leaderboards count recorded rounds and wins from the activity ledger", async () => {
  const prisma = { currencyTransaction: { groupBy: async () => [
    { userId: "member-1", type: "guess_win", _count: { _all: 4 }, _sum: { amount: 100 } },
    { userId: "member-1", type: "rps_loss", _count: { _all: 3 }, _sum: { amount: 0 } },
    { userId: "member-2", type: "vault_win", _count: { _all: 2 }, _sum: { amount: 50 } },
    { userId: "member-2", type: "coinflip_loss", _count: { _all: 5 }, _sum: { amount: 0 } },
    { userId: "member-1", type: "pattern_forge_round", _count: { _all: 6 }, _sum: { amount: 0 } },
    { userId: "member-2", type: "pattern_forge_play", _count: { _all: 2 }, _sum: { amount: 0 } }
  ] } };
  assert.deepEqual(await getLeaderboardEntries(prisma, "played"), [
    { userId: "member-1", score: 13 }, { userId: "member-2", score: 9 }
  ].sort((a, b) => a.userId.localeCompare(b.userId)));
  assert.deepEqual(await getLeaderboardEntries(prisma, "wins"), [
    { userId: "member-1", score: 10 }, { userId: "member-2", score: 2 }
  ]);
});


test("Pattern Forge leaderboard ranks correct rounds from the activity ledger", async () => {
  const prisma = { currencyTransaction: { groupBy: async () => [
    { userId: "member-1", type: "pattern_forge_round", _count: { _all: 8 }, _sum: { amount: 0 } },
    { userId: "member-2", type: "pattern_forge_round", _count: { _all: 3 }, _sum: { amount: 0 } },
    { userId: "member-2", type: "pattern_forge_play", _count: { _all: 4 }, _sum: { amount: 0 } }
  ] } };
  assert.deepEqual(await getLeaderboardEntries(prisma, "pattern"), [
    { userId: "member-1", score: 8 }, { userId: "member-2", score: 3 }
  ]);
});

test("achievement leaderboard counts unlocked lifetime milestones", async () => {
  const prisma = {
    currencyTransaction: { groupBy: async () => [
      { userId: "member-1", type: "work_shift", _count: { _all: 1 }, _sum: { amount: 80 } },
      { userId: "member-1", type: "guess_win", _count: { _all: 10 }, _sum: { amount: 250 } },
      { userId: "member-1", type: "daily", _count: { _all: 1 }, _sum: { amount: 1000 } }
    ] },
    currencyPurchase: { groupBy: async () => [] }
  };
  const rows = await getLeaderboardEntries(prisma, "achievements");
  assert.equal(rows[0].userId, "member-1");
  assert.ok(rows[0].score >= 3);
});

test("leaderboard panel matches compact reference layout and keeps four controls", async () => {
  const response = await renderLeaderboardPage({
    currencyAccount: { findMany: async () => Array.from({ length: 12 }, (_, index) => ({
      userId: "member-" + (index + 1), balance: 1200 - index * 10
    })) }
  }, "money", "member-11", 1, "https://cdn.example.com/avero.png");
  assert.equal(response.flags > 0, true);
  const panel = response.components[0].toJSON();
  const text = panel.components.flatMap((component) => [
    ...(component.type === 10 ? [component.content] : []),
    ...(component.type === 9 ? component.components.filter((child) => child.type === 10).map((child) => child.content) : [])
  ]).join("\n");
  assert.match(text, /GLOBAL AVERO LEADERBOARD/);
  assert.ok(text.includes("PAGE 2 / 2"));
  assert.match(text, /<@member-11>/);
  assert.ok(text.includes("**11.**  <@member-11>"));
  assert.ok(panel.components.some((component) => component.type === 9), "header uses a thumbnail section");
  const controls = panel.components.find((component) => component.type === 1);
  assert.equal(controls.components.length, 4);
  assert.ok(controls.components[0].custom_id.includes("leaderboard_prev"));
  assert.ok(controls.components[1].custom_id.includes("leaderboard_category"));
  assert.ok(controls.components[2].custom_id.includes("leaderboard_next"));
  assert.ok(controls.components[3].custom_id.includes("leaderboard_info"));
});

test("leaderboard category control cycles through all supported rankings", () => {
  assert.equal(nextLeaderboardCategory("money"), "shifts");
  assert.equal(nextLeaderboardCategory("achievements"), "pattern");
  assert.equal(nextLeaderboardCategory("pattern"), "money");
});

test("invalid leaderboard category is rejected", async () => {
  await assert.rejects(() => getLeaderboardEntries({}, "unknown"), /valid Avero leaderboard category/);
});
