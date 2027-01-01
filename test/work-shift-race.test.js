import test from "node:test";
import assert from "node:assert/strict";
import { runJobShift } from "../src/db/work-repository.js";

test("a stale career snapshot cannot award a salary after a job-state change", async () => {
  const current = { guildId: "__avero_global__", userId: "user-1", jobId: "barista", shifts: 2, careerShifts: 4, promotions: 0, lastShiftAt: null };
  let salaryWrites = 0;
  let ledgerWrites = 0;
  const tx = {
    currencyAccount: {
      async upsert() { return {}; },
      async updateMany() { salaryWrites++; return { count: 1 }; },
      async findUnique() { return { balance: 0 }; }
    },
    memberJob: {
      async findUnique() { return current; },
      async updateMany(args) {
        assert.equal(args.where.jobId, current.jobId);
        assert.equal(args.where.shifts, current.shifts);
        assert.equal(args.where.careerShifts, current.careerShifts);
        assert.equal(args.where.promotions, current.promotions);
        assert.equal(Object.hasOwn(args.where, "lastShiftAt"), false);
        // Simulate resignation or another state change winning the race.
        return { count: 0 };
      },
      async findUnique() { return { ...current, jobId: "unemployed" }; }
    },
    currencyTransaction: { async create() { ledgerWrites++; } }
  };
  const prisma = {
    memberJob: { async findUnique() { return current; } },
    async $transaction(callback) { return callback(tx); }
  };

  const result = await runJobShift(prisma, "guild-1", "user-1", { now: new Date("2026-11-20T12:00:00Z") });
  assert.equal(result.worked, false);
  assert.equal(result.reason, "not_employed");
  assert.equal(salaryWrites, 0);
  assert.equal(ledgerWrites, 0);
});

test("a concurrent shift never returns a cooldown timestamp that is already past", async () => {
  const now = new Date("2026-12-26T17:00:00.000Z");
  const latest = {
    guildId: "__avero_global__", userId: "user-2", jobId: "barista",
    shifts: 3, promotions: 0, lastShiftAt: new Date(now.getTime() - 6 * 60 * 60 * 1000)
  };
  const tx = {
    currencyAccount: { async upsert() {}, async updateMany() { return { count: 1 }; }, async findUnique() { return { balance: 0 }; } },
    memberJob: {
      async updateMany() { return { count: 0 }; },
      async findUnique() { return latest; }
    },
    currencyTransaction: { async create() { throw new Error("must not write ledger"); } }
  };
  const prisma = {
    memberJob: { async findUnique() { return { ...latest, lastShiftAt: new Date(latest.lastShiftAt) }; } },
    async $transaction(callback) { return callback(tx); }
  };
  const result = await runJobShift(prisma, "guild-1", "user-2", { now });
  assert.equal(result.worked, false);
  assert.equal(result.reason, "state_changed");
  assert.equal(result.nextAt, undefined);
});
