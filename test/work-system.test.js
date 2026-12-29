import test from "node:test";
import assert from "node:assert/strict";
import { WORK_JOBS, WORK_PROMOTION_THRESHOLDS } from "../src/bot/work-catalog.js";
import { applyForJob, getMemberJob, resignFromJob, runJobShift } from "../src/db/work-repository.js";

function fakePrisma() {
  let job = null;
  let account = null;
  const ledger = [];
  const prisma = {
    ledger,
    memberJob: {
      async findUnique() { return job ? { ...job } : null; },
      async create({ data }) {
        job = { ...data, id: "job-1", shifts: 0, careerShifts: 0, promotions: 0, lastShiftAt: null };
        return { ...job };
      },
      async update({ data }) { job = { ...job, ...data }; return { ...job }; },
      async updateMany({ where, data }) {
        if (!job) return { count: 0 };
        if (where.jobId && job.jobId !== where.jobId) return { count: 0 };
        if (where.shifts !== undefined && job.shifts !== where.shifts) return { count: 0 };
        if (where.promotions !== undefined && job.promotions !== where.promotions) return { count: 0 };
        if (where.careerShifts !== undefined && job.careerShifts !== where.careerShifts) return { count: 0 };
        if (where.lastShiftAt !== undefined && job.lastShiftAt !== where.lastShiftAt) return { count: 0 };
        const allowed = where.OR
          ? where.OR.some((condition) => condition.lastShiftAt === null
            ? job.lastShiftAt === null
            : job.lastShiftAt instanceof Date && job.lastShiftAt <= condition.lastShiftAt.lte)
          : true;
        if (!allowed) return { count: 0 };
        if (data.jobId !== undefined) job.jobId = data.jobId;
        if (data.shifts?.increment) job.shifts += data.shifts.increment;
        if (data.careerShifts?.increment) job.careerShifts = (job.careerShifts ?? 0) + data.careerShifts.increment;
        if (data.shifts !== undefined && typeof data.shifts === "number") job.shifts = data.shifts;
        if (data.promotions !== undefined) job.promotions = data.promotions;
        if (data.lastShiftAt) job.lastShiftAt = data.lastShiftAt;
        return { count: 1 };
      }
    },
    currencyAccount: {
      async upsert() { if (!account) account = { balance: 0 }; return account; },
      async updateMany({ data }) { account.balance += data.balance.increment; return { count: 1 }; },
      async findUnique() { return account ? { ...account } : null; }
    },
    currencyTransaction: { async create({ data }) { ledger.push(data); return data; } },
    async $transaction(callback) { return callback(prisma); }
  };
  return prisma;
}

test("Avero work catalog contains 20 distinct realistic careers", () => {
  assert.equal(WORK_JOBS.length, 20);
  assert.equal(new Set(WORK_JOBS.map((job) => job.id)).size, 20);
  assert.ok(WORK_JOBS.every((job) => job.salary >= 70 && job.salary <= 150));
});

test("members can apply for one job and cannot silently overwrite it", async () => {
  const prisma = fakePrisma();
  const applied = await applyForJob(prisma, "guild", "member", "barista");
  const duplicate = await applyForJob(prisma, "guild", "member", "barista");
  const change = await applyForJob(prisma, "guild", "member", "developer");
  assert.equal(applied.applied, true);
  assert.equal(duplicate.reason, "already_in_job");
  assert.equal(change.reason, "employed");
  assert.equal((await getMemberJob(prisma, "guild", "member")).jobId, "barista");
});

test("job shifts pay salary, enforce cooldown, and grant three promotions", async () => {
  const prisma = fakePrisma();
  const start = new Date("2026-11-01T12:00:00.000Z");
  await applyForJob(prisma, "guild", "member", "barista");
  const first = await runJobShift(prisma, "guild", "member", { now: start });
  assert.equal(first.worked, true);
  assert.equal(first.salary, 70);
  const tooSoon = await runJobShift(prisma, "guild", "member", { now: new Date(start.getTime() + 1000) });
  assert.equal(tooSoon.reason, "cooldown");

  for (let shift = 2; shift <= 50; shift++) {
    const now = new Date(start.getTime() + (shift - 1) * 60 * 60 * 1000);
    await runJobShift(prisma, "guild", "member", { now });
  }
  const final = await getMemberJob(prisma, "guild", "member");
  assert.equal(final.shifts, 50);
  assert.equal(final.promotions, 3);
  assert.equal(WORK_PROMOTION_THRESHOLDS.length, 3);
  assert.equal(prisma.ledger.length, 50);
  assert.ok(prisma.ledger.every((entry) => entry.currency === "coins"));
});

test("resigning removes the active career and allows a new application", async () => {
  const prisma = fakePrisma();
  await applyForJob(prisma, "guild", "member", "barista");
  const firstShiftAt = new Date("2026-11-01T12:00:00.000Z");
  await runJobShift(prisma, "guild", "member", { now: firstShiftAt });
  assert.equal((await resignFromJob(prisma, "guild", "member")).resigned, true);
  assert.equal(await getMemberJob(prisma, "guild", "member"), null);
  await prisma.memberJob.update({ data: { careerShifts: 15 } });
  const reapplied = await applyForJob(prisma, "guild", "member", "developer");
  assert.equal(reapplied.applied, true);
  const blocked = await runJobShift(prisma, "guild", "member", { now: new Date(firstShiftAt.getTime() + 1000) });
  assert.equal(blocked.reason, "cooldown");
  const afterCooldown = await runJobShift(prisma, "guild", "member", { now: new Date(firstShiftAt.getTime() + 60 * 60 * 1000) });
  assert.equal(afterCooldown.worked, true);
  assert.equal(afterCooldown.salary, 140);
});


test("owned work tools add a small shift bonus and shorten cooldown without changing promotion rules", async () => {
  const prisma = fakePrisma();
  const start = new Date("2026-11-01T12:00:00.000Z");
  await applyForJob(prisma, "guild", "member", "barista");
  const first = await runJobShift(prisma, "guild", "member", { now: start, bonusCoins: 5, cooldownMs: 55 * 60 * 1000 });
  assert.equal(first.salary, 75);
  assert.equal(first.cooldownMs, 55 * 60 * 1000);
  const tooSoon = await runJobShift(prisma, "guild", "member", { now: new Date(start.getTime() + 54 * 60 * 1000), cooldownMs: 55 * 60 * 1000 });
  assert.equal(tooSoon.reason, "cooldown");
  const ready = await runJobShift(prisma, "guild", "member", { now: new Date(start.getTime() + 55 * 60 * 1000), cooldownMs: 55 * 60 * 1000 });
  assert.equal(ready.worked, true);
});

test("resignation cannot overwrite a career state that changed concurrently", async () => {
  const prisma = fakePrisma();
  await applyForJob(prisma, "guild", "member", "barista");
  prisma.memberJob.updateMany = async () => ({ count: 0 });
  const result = await resignFromJob(prisma, "guild", "member");
  assert.equal(result.resigned, false);
  assert.equal(result.reason, "state_changed");
  assert.equal(result.current.jobId, "barista");
});

test("resignation retries when only shift counters changed during the request", async () => {
  const prisma = fakePrisma();
  await applyForJob(prisma, "guild", "member", "barista");
  const originalUpdateMany = prisma.memberJob.updateMany.bind(prisma.memberJob);
  let attempts = 0;
  prisma.memberJob.updateMany = async (args) => {
    attempts++;
    if (attempts === 1) {
      await prisma.memberJob.update({ data: {
        shifts: 1,
        careerShifts: 1,
        promotions: 0,
        lastShiftAt: new Date("2026-12-29T08:00:00.000Z")
      } });
      return { count: 0 };
    }
    return originalUpdateMany(args);
  };
  const result = await resignFromJob(prisma, "guild", "member");
  assert.equal(result.resigned, true);
  assert.equal(attempts, 2);
  assert.equal((await getMemberJob(prisma, "guild", "member")), null);
});

test("a work shift retries once when its first state comparison loses a race", async () => {
  const prisma = fakePrisma();
  await applyForJob(prisma, "guild", "member", "barista");
  const originalUpdateMany = prisma.memberJob.updateMany.bind(prisma.memberJob);
  let comparisons = 0;
  prisma.memberJob.updateMany = async (args) => {
    comparisons++;
    if (comparisons === 1) return { count: 0 };
    return originalUpdateMany(args);
  };
  const result = await runJobShift(prisma, "guild", "member", { now: new Date("2026-12-26T18:00:00.000Z") });
  assert.equal(result.worked, true);
  assert.equal(comparisons, 2);
  assert.equal(prisma.ledger.length, 1);
  assert.equal(prisma.ledger[0].amount, 70);
});

test("concurrent first-time applications return the winning career instead of throwing", async () => {
  const prisma = fakePrisma();
  const originalCreate = prisma.memberJob.create.bind(prisma.memberJob);
  let creates = 0;
  prisma.memberJob.create = async ({ data }) => {
    creates++;
    if (creates === 1) {
      await originalCreate({ data: { ...data, jobId: "barista" } });
      const error = new Error("Unique constraint failed");
      error.code = "P2002";
      throw error;
    }
    return originalCreate({ data });
  };
  const result = await applyForJob(prisma, "guild", "member", "barista");
  assert.equal(result.applied, false);
  assert.equal(result.reason, "already_in_job");
  assert.equal(result.current.jobId, "barista");
});

test("reapplying after resignation checks lifetime career shifts atomically", async () => {
  const prisma = fakePrisma();
  await applyForJob(prisma, "guild", "member", "barista");
  await prisma.memberJob.update({ data: { jobId: "unemployed", careerShifts: 14 } });
  const result = await applyForJob(prisma, "guild", "member", "developer");
  assert.equal(result.applied, false);
  assert.equal(result.reason, "locked");
  assert.equal(result.requiredShifts, 15);
  assert.equal(result.careerShifts, 14);
});

test("work career lifecycle uses real SQLite transactions", { skip: !process.env.AVERO_SQLITE_TEST_URL }, async () => {
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  const { PrismaClient } = await import("../generated/sqlite-client/client.ts");
  const prisma = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: process.env.AVERO_SQLITE_TEST_URL })
  });
  const userId = "work-sqlite-test-" + process.pid + "-" + Date.now();
  const globalGuildId = "__avero_global__";
  try {
    await applyForJob(prisma, "guild-a", userId, "barista");
    const start = new Date("2026-12-28T12:00:00.000Z");
    const first = await runJobShift(prisma, "guild-a", userId, { now: start });
    assert.equal(first.worked, true);
    assert.equal(first.salary, 70);
    assert.equal(first.account.balance, 70);

    const blocked = await runJobShift(prisma, "guild-b", userId, {
      now: new Date(start.getTime() + 1000)
    });
    assert.equal(blocked.worked, false);
    assert.equal(blocked.reason, "cooldown");

    for (let shift = 2; shift <= 15; shift++) {
      const result = await runJobShift(prisma, "guild-a", userId, {
        now: new Date(start.getTime() + (shift - 1) * 60 * 60 * 1000)
      });
      assert.equal(result.worked, true, "shift " + shift + " should complete");
    }
    const beforeResign = await getMemberJob(prisma, "guild-b", userId);
    assert.equal(beforeResign.careerShifts, 15);
    assert.equal(beforeResign.promotions, 1);

    const resigned = await resignFromJob(prisma, "guild-a", userId);
    assert.equal(resigned.resigned, true);
    assert.equal(await getMemberJob(prisma, "guild-a", userId), null);

    const reapplied = await applyForJob(prisma, "guild-b", userId, "developer");
    assert.equal(reapplied.applied, true);
    assert.equal(reapplied.current.careerShifts, 15);
    assert.equal(reapplied.current.shifts, 0);

    const account = await prisma.currencyAccount.findUnique({
      where: { guildId_userId: { guildId: globalGuildId, userId } }
    });
    const ledger = await prisma.currencyTransaction.findMany({
      where: { guildId: globalGuildId, userId, type: "work_shift" }
    });
    assert.equal(account.balance, 10 * 70 + 5 * 81);
    assert.equal(ledger.length, 15);

    const concurrentUserId = userId + "-concurrent";
    await applyForJob(prisma, "guild-a", concurrentUserId, "barista");
    const concurrentNow = new Date("2026-12-29T12:00:00.000Z");
    const concurrentResults = await Promise.all([
      runJobShift(prisma, "guild-a", concurrentUserId, { now: concurrentNow }),
      runJobShift(prisma, "guild-b", concurrentUserId, { now: concurrentNow })
    ]);
    assert.equal(concurrentResults.filter((result) => result.worked).length, 1);
    assert.equal(concurrentResults.filter((result) => result.reason === "cooldown").length, 1);
    const concurrentAccount = await prisma.currencyAccount.findUnique({
      where: { guildId_userId: { guildId: globalGuildId, userId: concurrentUserId } }
    });
    const concurrentLedger = await prisma.currencyTransaction.findMany({
      where: { guildId: globalGuildId, userId: concurrentUserId, type: "work_shift" }
    });
    assert.equal(concurrentAccount.balance, 70);
    assert.equal(concurrentLedger.length, 1);
    await prisma.currencyTransaction.deleteMany({ where: { guildId: globalGuildId, userId: concurrentUserId } });
    await prisma.currencyAccount.deleteMany({ where: { guildId: globalGuildId, userId: concurrentUserId } });
    await prisma.memberJob.deleteMany({ where: { guildId: globalGuildId, userId: concurrentUserId } });
  } finally {
    await prisma.currencyTransaction.deleteMany({ where: { guildId: globalGuildId, userId } });
    await prisma.currencyAccount.deleteMany({ where: { guildId: globalGuildId, userId } });
    await prisma.memberJob.deleteMany({ where: { guildId: globalGuildId, userId } });
    await prisma.$disconnect();
  }
});

test("work shifts retry transient SQLite write-lock conflicts without losing the reward", async () => {
  const prisma = fakePrisma();
  await applyForJob(prisma, "guild", "member", "barista");
  const originalTransaction = prisma.$transaction.bind(prisma);
  let attempts = 0;
  prisma.$transaction = async (callback) => {
    attempts++;
    if (attempts === 1) {
      const error = new Error("SQLITE_BUSY: database is locked");
      error.code = "SQLITE_BUSY";
      throw error;
    }
    return originalTransaction(callback);
  };
  const result = await runJobShift(prisma, "guild", "member", {
    now: new Date("2026-12-28T18:00:00.000Z")
  });
  assert.equal(result.worked, true);
  assert.equal(attempts, 2);
  assert.equal(prisma.ledger.length, 1);
  assert.equal(prisma.ledger[0].amount, 70);
});
