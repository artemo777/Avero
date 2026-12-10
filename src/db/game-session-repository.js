import { randomUUID } from "node:crypto";

const SESSION_MAX_AGE_MS = 15 * 60 * 1000;
const GLOBAL_SCOPE_ID = "__avero_global__";
const validGameId = (id) => typeof id === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(id);
function required(value, name) { if (typeof value !== "string" || !value.trim()) throw new TypeError(name + " is required."); return value.trim(); }
function validDate(now) { if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new TypeError("Invalid now."); }

const creationLocks = new Map();

async function withCreationLock(key, operation) {
  const previous = creationLocks.get(key) ?? Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  creationLocks.set(key, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (creationLocks.get(key) === current) creationLocks.delete(key);
  }
}

export async function createGameSession(prisma, guildId, userId, gameId, payload, { now = new Date(), expiresInMs = SESSION_MAX_AGE_MS } = {}) {
  guildId = required(guildId, "guildId"); userId = required(userId, "userId");
  if (!validGameId(gameId)) throw new TypeError("Invalid gameId.");
  validDate(now);
  if (!Number.isSafeInteger(expiresInMs) || expiresInMs <= 0) throw new TypeError("Invalid session expiry.");
  const expiresAt = new Date(now.getTime() + expiresInMs);
  if (Number.isNaN(expiresAt.getTime())) throw new TypeError("Session expiry is out of range.");
  const data = { id: randomUUID(), guildId, userId, gameId, status: "active", payload, createdAt: now, expiresAt };
  const lockKey = JSON.stringify([guildId, userId, gameId]);
  return withCreationLock(lockKey, async () => {
    if (typeof prisma.$transaction === "function") {
      return prisma.$transaction(async (tx) => {
        // PostgreSQL advisory locks protect across processes. SQLite uses the
        // in-process keyed lock above and its serialized write transactions.
        if (process.env.AVERO_DB_PROVIDER !== "sqlite" && typeof tx.$queryRaw === "function") {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS lock_result`;
        }
        await tx.gameSession.updateMany({ where: { status: "active", expiresAt: { lte: now } }, data: { status: "expired" } });
        await tx.gameSession.updateMany({ where: { guildId, userId, gameId, status: "active" }, data: { status: "superseded" } });
        return tx.gameSession.create({ data });
      });
    }
    await prisma.gameSession.updateMany({ where: { status: "active", expiresAt: { lte: now } }, data: { status: "expired" } });
    await prisma.gameSession.updateMany({ where: { guildId, userId, gameId, status: "active" }, data: { status: "superseded" } });
    return prisma.gameSession.create({ data });
  });
}

export async function getActiveGameSession(prisma, guildId, userId, sessionId, now = new Date()) {
  required(guildId, "guildId"); required(userId, "userId"); required(sessionId, "sessionId"); validDate(now);
  return prisma.gameSession.findFirst({ where: { id: sessionId, guildId, userId, status: "active", expiresAt: { gt: now } } });
}

/** Atomically transitions an owned, unexpired session from active to claimed. */
export async function claimGameSession(prisma, guildId, userId, sessionId, { now = new Date() } = {}) {
  required(guildId, "guildId"); required(userId, "userId"); required(sessionId, "sessionId"); validDate(now);
  return prisma.gameSession.updateMany({
    where: { id: sessionId, guildId, userId, status: "active", expiresAt: { gt: now } },
    data: { status: "claimed", completedAt: now }
  });
}

/** Atomically consumes an active session and awards coins in the same transaction. */
export async function settleGameSessionReward(prisma, guildId, userId, sessionId, amount, {
  type = "game_reward", activityType = null, cooldownMs = 60_000, now = new Date()
} = {}) {
  guildId = required(guildId, "guildId"); userId = required(userId, "userId"); sessionId = required(sessionId, "sessionId");
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new TypeError("Reward amount must be a positive safe integer.");
  if (typeof type !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(type)) throw new TypeError("Invalid reward type.");
  if (activityType !== null && (typeof activityType !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(activityType))) throw new TypeError("Invalid activity type.");
  if (!Number.isSafeInteger(cooldownMs) || cooldownMs < 1) throw new TypeError("Game reward cooldown must be a positive safe integer.");
  validDate(now);
  const cooldownCutoff = new Date(now.getTime() - cooldownMs);
  if (Number.isNaN(cooldownCutoff.getTime())) throw new TypeError("Game reward cooldown must produce a valid cutoff date.");
  return prisma.$transaction(async (tx) => {
    const key = { guildId: GLOBAL_SCOPE_ID, userId };
    await tx.currencyAccount.upsert({ where: { guildId_userId: key }, create: key, update: {} });
    const sessionClaim = await tx.gameSession.updateMany({
      where: { id: sessionId, guildId, userId, status: "active", expiresAt: { gt: now } },
      data: { status: "claimed", completedAt: now }
    });
    if (sessionClaim.count !== 1) return { awarded: false, reason: "session_unavailable" };
    const accountClaim = await tx.currencyAccount.updateMany({
      where: {
        ...key,
        OR: [
          { lastGameRewardAt: null },
          { lastGameRewardAt: { lte: cooldownCutoff } }
        ]
      },
      data: { balance: { increment: amount }, lastGameRewardAt: now }
    });
    if (accountClaim.count === 0) {
      await tx.gameSession.updateMany({
        where: { id: sessionId, guildId, userId, status: "claimed" },
        data: { status: "active", completedAt: null }
      });
      const account = await tx.currencyAccount.findUnique({ where: { guildId_userId: key } });
      return { awarded: false, reason: "cooldown", account };
    }
    if (accountClaim.count !== 1) throw new Error("Could not update the currency account for the game reward.");
    await tx.currencyTransaction.create({ data: { ...key, amount, type, createdAt: now } });
    if (activityType) await tx.currencyTransaction.create({ data: { ...key, amount: 0, type: activityType, createdAt: now } });
    const account = await tx.currencyAccount.findUnique({ where: { guildId_userId: key } });
    return { awarded: true, amount, account };
  });
}

export async function completeGameSession(prisma, guildId, userId, sessionId, { now = new Date(), activityType = null } = {}) {
  required(guildId, "guildId"); required(userId, "userId"); required(sessionId); validDate(now);
  if (activityType !== null && (typeof activityType !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(activityType))) throw new TypeError("Invalid activity type.");
  if (!activityType) return prisma.gameSession.updateMany({ where: { id: sessionId, guildId, userId, status: "active", expiresAt: { gt: now } }, data: { status: "completed", completedAt: now } });
  return prisma.$transaction(async (tx) => {
    const result = await tx.gameSession.updateMany({ where: { id: sessionId, guildId, userId, status: "active", expiresAt: { gt: now } }, data: { status: "completed", completedAt: now } });
    if (result.count === 1) await tx.currencyTransaction.create({ data: { guildId: GLOBAL_SCOPE_ID, userId, amount: 0, type: activityType, createdAt: now } });
    return result;
  });
}

export async function expireGameSessions(prisma, now = new Date()) {
  validDate(now);
  return prisma.gameSession.updateMany({ where: { status: "active", expiresAt: { lte: now } }, data: { status: "expired" } });
}
