import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateReputation, giveReputation, DEFAULT_REPUTATION_DAILY_LIMIT,
  getReputationDayWindow, resolveReputationDailyLimit
} from "../src/db/reputation-repository.js";

function createFakePrisma() {
  const cooldowns = new Map();
  const votes = [];
  const tx = {
    reputationCooldown: {
      async upsert({ where, create }) {
        const key = where.guildId_giverId.guildId + ":" + where.guildId_giverId.giverId;
        if (!cooldowns.has(key)) cooldowns.set(key, { ...create });
        return cooldowns.get(key);
      },
      async updateMany({ where, data }) {
        const row = cooldowns.get(where.guildId + ":" + where.giverId);
        row.lastGivenAt = data.lastGivenAt;
        return { count: 1 };
      }
    },
    reputationVote: {
      async count({ where }) {
        return votes.filter((vote) => vote.guildId === where.guildId && vote.giverId === where.giverId &&
          vote.createdAt >= where.createdAt.gte && vote.createdAt < where.createdAt.lt).length;
      },
      async create({ data }) {
        const vote = { id: String(votes.length + 1), ...data };
        votes.push(vote);
        return vote;
      }
    }
  };
  return { votes, $transaction: (callback) => callback(tx) };
}

test("net reputation keeps positive and negative totals separate", () => {
  assert.deepEqual(calculateReputation(146, 18), { positive: 146, negative: 18, net: 128 });
});

test("invalid score inputs are normalized safely", () => {
  assert.deepEqual(calculateReputation(undefined, -4), { positive: 0, negative: 0, net: 0 });
  assert.deepEqual(calculateReputation("5", "2"), { positive: 5, negative: 2, net: 3 });
});

test("default daily reputation allowance is three votes", () => {
  assert.equal(DEFAULT_REPUTATION_DAILY_LIMIT, 3);
});

test("UTC vote window resets at midnight", () => {
  const window = getReputationDayWindow(new Date("2026-11-09T23:59:00.000Z"));
  assert.equal(window.start.toISOString(), "2026-11-09T00:00:00.000Z");
  assert.equal(window.end.toISOString(), "2026-11-10T00:00:00.000Z");
});

test("a member can give three votes per UTC day and the fourth is rejected", async () => {
  const prisma = createFakePrisma();
  const now = new Date("2026-11-09T12:00:00.000Z");
  const results = [];
  for (let index = 0; index < 4; index += 1) {
    results.push(await giveReputation(prisma, {
      guildId: "guild", giverId: "giver", receiverId: "target-" + index, value: 1,
      now: new Date(now.getTime() + index * 1000)
    }));
  }
  assert.deepEqual(results.map((result) => result.ok), [true, true, true, false]);
  assert.equal(results[3].code, "DAILY_LIMIT");
  assert.equal(results[3].limit, 3);
  assert.equal(results[3].retryAt.toISOString(), "2026-11-10T00:00:00.000Z");
  assert.equal(prisma.votes.length, 3);
});

test("daily reputation allowance resets on the next UTC day", async () => {
  const prisma = createFakePrisma();
  const beforeMidnight = new Date("2026-11-09T23:59:00.000Z");
  for (let index = 0; index < 3; index += 1) {
    await giveReputation(prisma, { guildId: "guild", giverId: "giver", receiverId: "a" + index, value: 1, now: beforeMidnight });
  }
  const nextDay = await giveReputation(prisma, {
    guildId: "guild", giverId: "giver", receiverId: "next-day", value: 1,
    now: new Date("2026-11-10T00:00:00.000Z")
  });
  assert.equal(nextDay.ok, true);
  assert.equal(prisma.votes.length, 4);
});

test("role and personal rules grant higher daily vote allowances", () => {
  const settings = { roleBonusRules: [
    { roleId: "role-a", coins: 0, gems: 0, voteLimit: 5 },
    { roleId: "role-b", coins: 0, gems: 0, voteLimit: 8 },
    { userId: "user-a", coins: 0, gems: 0, voteLimit: 12 }
  ] };
  assert.equal(resolveReputationDailyLimit(settings, { roles: ["role-a"] }, "member"), 5);
  assert.equal(resolveReputationDailyLimit(settings, { roles: ["role-a", "role-b"] }, "member"), 8);
  assert.equal(resolveReputationDailyLimit(settings, { roles: ["role-b"] }, "user-a"), 12);
  assert.equal(resolveReputationDailyLimit({}, { roles: [] }, "member"), 3);
});

test("self-votes and reasonless negative votes are rejected", async () => {
  const prisma = createFakePrisma();
  const now = new Date("2026-11-09T12:00:00.000Z");
  await assert.rejects(
    giveReputation(prisma, { guildId: "guild", giverId: "same", receiverId: "same", value: 1, now }),
    /yourself/
  );
  await assert.rejects(
    giveReputation(prisma, { guildId: "guild", giverId: "giver", receiverId: "target", value: -1, now }),
    /short, respectful reason/
  );
  assert.equal(prisma.votes.length, 0);
});
