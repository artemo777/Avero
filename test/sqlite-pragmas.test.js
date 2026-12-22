import test from "node:test";
import assert from "node:assert/strict";
import { configureSqlitePragmas, SQLITE_BUSY_TIMEOUT_MS } from "../src/db/client.js";

test("configures WAL, a bounded busy timeout, and normal synchronous mode", async () => {
  const calls = [];
  const prisma = {
    async $queryRawUnsafe(sql) { calls.push(["query", sql]); return [{ journal_mode: "wal" }]; },
    async $executeRawUnsafe(sql) { calls.push(["execute", sql]); }
  };
  const logs = [];
  await configureSqlitePragmas(prisma, { info: (...args) => logs.push(args), warn: (...args) => logs.push(args) });
  assert.deepEqual(calls, [
    ["query", "PRAGMA journal_mode = WAL"],
    ["execute", "PRAGMA busy_timeout = " + SQLITE_BUSY_TIMEOUT_MS],
    ["execute", "PRAGMA synchronous = NORMAL"]
  ]);
  assert.equal(SQLITE_BUSY_TIMEOUT_MS, 15_000);
  assert.match(logs[0][0], /WAL mode enabled/);
});

test("warns but still configures timeout when SQLite cannot enter WAL mode", async () => {
  const calls = [];
  const warnings = [];
  const prisma = {
    async $queryRawUnsafe() { return [{ journal_mode: "delete" }]; },
    async $executeRawUnsafe(sql) { calls.push(sql); }
  };
  await configureSqlitePragmas(prisma, { warn: (...args) => warnings.push(args) });
  assert.equal(warnings.length, 1);
  assert.deepEqual(calls, [
    "PRAGMA busy_timeout = " + SQLITE_BUSY_TIMEOUT_MS,
    "PRAGMA synchronous = NORMAL"
  ]);
});