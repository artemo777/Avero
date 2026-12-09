import test from "node:test";
import assert from "node:assert/strict";
import { awardGameReward, claimDailyReward, getCurrencyAccount } from "../src/db/currency-repository.js";

function createFakePrisma() {
  const accounts = new Map();
  const transactions = [];
  const keyOf = ({ guildId, userId }) => guildId + ":" + userId;
  const prisma = {
    accounts,
    transactions,
    $transaction: (callback) => callback(prisma),
    currencyAccount: {
      async upsert({ where, create }) {
        const key = keyOf(where.guildId_userId);
        if (!accounts.has(key)) accounts.set(key, { ...create, balance: 0, gemBalance: 0, lastDailyAt: null, dailyStreak: 0, lastGameRewardAt: null });
        return accounts.get(key);
      },
      async findUnique({ where }) {
        const account = accounts.get(keyOf(where.guildId_userId));
        return account ? { ...account } : null;
      },
      async updateMany({ where, data }) {
        const account = accounts.get(keyOf(where));
        if (!account) return { count: 0 };
        if (where.balance?.gte !== undefined && account.balance < where.balance.gte) return { count: 0 };
        if (where.OR) {
          const timestampField = Object.keys(where.OR[0]).find((field) => field.startsWith("last"));
          const current = account[timestampField];
          const eligible = where.OR.some((condition) => {
            if (condition[timestampField] === null) return current === null;
            return current instanceof Date && current <= condition[timestampField].lte;
          });
          if (!eligible) return { count: 0 };
        }
        if (data.balance?.increment !== undefined) account.balance += data.balance.increment;
        if (data.gemBalance?.increment !== undefined) account.gemBalance += data.gemBalance.increment;
        for (const [field, value] of Object.entries(data)) {
          if ((field.startsWith("last") || field === "dailyStreak") && value !== undefined) account[field] = value;
        }
        return { count: 1 };
      }
    },
    currencyTransaction: {
      async create({ data }) {
        transactions.push(data);
        return data;
      }
    }
  };
  return prisma;
}

test("daily reward cooldown and balance are shared across servers", async () => {
  const prisma = createFakePrisma();
  const now = new Date("2026-10-28T12:00:00.000Z");

  const first = await claimDailyReward(prisma, "lightx", "user-1", { amount: 100, now });
  assert.equal(first.claimed, true);
  assert.equal(first.account.balance, 100);

  const second = await claimDailyReward(prisma, "lightx", "user-1", { amount: 100, now });
  assert.equal(second.claimed, false);
  assert.equal(second.account.balance, 100);

  const otherServer = await claimDailyReward(prisma, "test-server", "user-1", { amount: 100, now });
  assert.equal(otherServer.claimed, false);
  assert.equal(otherServer.account.balance, 100);
  assert.equal(prisma.transactions.length, 1);
});

test("parallel daily claims award coins only once", async () => {
  const prisma = createFakePrisma();
  const now = new Date("2026-10-28T12:00:00.000Z");

  const results = await Promise.all([
    claimDailyReward(prisma, "lightx", "user-concurrent-daily", { amount: 100, now }),
    claimDailyReward(prisma, "lightx", "user-concurrent-daily", { amount: 100, now })
  ]);

  assert.equal(results.filter((result) => result.claimed).length, 1);
  assert.equal((await getCurrencyAccount(prisma, "lightx", "user-concurrent-daily")).balance, 100);
  assert.equal(prisma.transactions.filter((transaction) => transaction.type === "daily").length, 1);
});

test("game rewards update the global balance and create a ledger entry", async () => {
  const prisma = createFakePrisma();
  const now = new Date("2026-10-28T12:00:00.000Z");

  const result = await awardGameReward(prisma, "lightx", "winner-1", 25, {
    type: "guess_win",
    now
  });

  assert.equal(result.awarded, true);
  assert.equal(result.amount, 25);
  assert.equal(result.account.balance, 25);
  assert.deepEqual(prisma.transactions, [{
    guildId: "__avero_global__",
    userId: "winner-1",
    amount: 25,
    type: "guess_win",
    createdAt: now
  }]);

  const otherServer = await getCurrencyAccount(prisma, "test-server", "winner-1");
  assert.equal(otherServer.balance, 25);
});

test("game reward rejects invalid amounts and ledger types", async () => {
  const prisma = createFakePrisma();
  await assert.rejects(awardGameReward(prisma, "lightx", "winner-2", 0), /Game reward/);
  await assert.rejects(awardGameReward(prisma, "lightx", "winner-2", 10, { type: "Bad Type" }), /lowercase identifier/);
});


test("daily reward is available exactly at the cooldown boundary", async () => {
  const prisma = createFakePrisma();
  const firstAt = new Date("2026-10-27T12:00:00.000Z");
  const nextAt = new Date(firstAt.getTime() + 86_400_000);

  const first = await claimDailyReward(prisma, "lightx", "boundary-user", { now: firstAt });
  const tooEarly = await claimDailyReward(prisma, "lightx", "boundary-user", {
    now: new Date(nextAt.getTime() - 1)
  });
  const atBoundary = await claimDailyReward(prisma, "lightx", "boundary-user", { now: nextAt });

  assert.equal(first.claimed, true);
  assert.equal(tooEarly.claimed, false);
  assert.equal(atBoundary.claimed, true);
  assert.equal(atBoundary.account.balance, 205);
  assert.equal(prisma.transactions.filter((transaction) => transaction.type === "daily").length, 2);
});


test("daily streak increments on consecutive UTC days and resets after a missed day", async () => {
  const prisma = createFakePrisma();
  const first = await claimDailyReward(prisma, "lightx", "streak-user", {
    now: new Date("2026-10-27T12:00:00.000Z")
  });
  const second = await claimDailyReward(prisma, "lightx", "streak-user", {
    now: new Date("2026-10-28T12:00:00.000Z")
  });
  const afterGap = await claimDailyReward(prisma, "lightx", "streak-user", {
    now: new Date("2026-10-30T12:00:00.000Z")
  });

  assert.equal(first.dailyStreak, 1);
  assert.equal(second.dailyStreak, 2);
  assert.equal(second.streakBonus, 5);
  assert.equal(second.amount, 105);
  assert.equal(afterGap.dailyStreak, 1);
  assert.equal(afterGap.account.dailyStreak, 1);
});

test("currency repository rejects invalid identifiers, cooldowns, and dates", async () => {
  const prisma = createFakePrisma();
  await assert.rejects(getCurrencyAccount(prisma, "", "user"), /guildId/);
  await assert.rejects(claimDailyReward(prisma, "guild", "user", { amount: 0 }), /Daily reward amount/);
  await assert.rejects(claimDailyReward(prisma, "guild", "user", { cooldownMs: 0 }), /Daily cooldown/);
  await assert.rejects(
    claimDailyReward(prisma, "guild", "user", { now: new Date("invalid") }),
    /valid Date/
  );
  assert.equal(prisma.transactions.length, 0);
});

test("a seven-day daily streak grants one gem without mixing coin and gem ledgers", async () => {
  const prisma = createFakePrisma();
  let result;
  for (let day = 1; day <= 7; day++) {
    result = await claimDailyReward(prisma, "guild-gems", "streak-user", {
      now: new Date(Date.UTC(2026, 9, day, 12))
    });
  }
  assert.equal(result.dailyStreak, 7);
  assert.equal(result.gemsAwarded, 1);
  assert.equal(result.account.balance, 805);
  assert.equal(result.amount, 130);
  assert.equal(result.streakBonus, 30);
  assert.equal(result.account.gemBalance, 1);
  assert.equal(prisma.transactions.filter((entry) => entry.currency === "gems").length, 1);
});


test("configured daily role bonuses atomically award gems and keep separate ledger entries", async () => {
  const prisma = createFakePrisma();
  const result = await claimDailyReward(prisma, "guild-bonus", "bonus-user", {
    amount: 125,
    gemBonus: 3,
    now: new Date("2026-12-09T12:00:00.000Z")
  });
  assert.equal(result.claimed, true);
  assert.equal(result.account.balance, 125);
  assert.equal(result.account.gemBalance, 3);
  assert.equal(result.gemsAwarded, 3);
  assert.deepEqual(prisma.transactions.filter((entry) => entry.currency === "gems").map((entry) => ({
    amount: entry.amount, type: entry.type
  })), [{ amount: 3, type: "role_bonus_gems" }]);
});
