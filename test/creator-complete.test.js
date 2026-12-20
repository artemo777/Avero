import test from "node:test";
import assert from "node:assert/strict";
import { encryptCreatorToken, decryptCreatorToken } from "../src/db/creator-token-crypto.js";
import {
  createCreatorOAuthState, consumeCreatorOAuthState, grantCreatorMilestone,
  recordCreatorInviteAttribution, saveCreatorRewardMilestone
} from "../src/db/creator-complete-repository.js";

test("creator platform tokens are authenticated and encrypted at rest", () => {
  const previous = process.env.CREATOR_TOKEN_ENCRYPTION_KEY;
  process.env.CREATOR_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const token = "platform-access-token";
    const encrypted = encryptCreatorToken(token);
    assert.notEqual(encrypted, token);
    assert.equal(decryptCreatorToken(encrypted), token);
    assert.throws(() => decryptCreatorToken(encrypted.slice(0, -2) + "xx"));
  } finally {
    if (previous === undefined) delete process.env.CREATOR_TOKEN_ENCRYPTION_KEY;
    else process.env.CREATOR_TOKEN_ENCRYPTION_KEY = previous;
  }
});

test("invite attribution is recorded once per joining member and server", async () => {
  const calls = [];
  const prisma = {
    creatorInviteAttribution: {
      create: async ({ data }) => { calls.push(data); return data; }
    }
  };
  const result = await recordCreatorInviteAttribution(prisma, {
    guildId: "guild-1", userId: "joined-1", inviterId: "creator-1", inviteCode: "invite"
  });
  assert.equal(result.created, true);
  assert.equal(calls[0].inviterId, "creator-1");
  const duplicate = await recordCreatorInviteAttribution({
    creatorInviteAttribution: { create: async () => { const error = new Error("duplicate"); error.code = "P2002"; throw error; } }
  }, { guildId: "guild-1", userId: "joined-1", inviterId: "creator-1" });
  assert.deepEqual(duplicate, { created: false, reason: "already_attributed" });
});

test("Creator Boost milestone configuration validates thresholds and reward targets", async () => {
  let args;
  const prisma = { creatorRewardMilestone: { upsert: async (value) => { args = value; return value.create; } } };
  const saved = await saveCreatorRewardMilestone(prisma, "guild-1", {
    key: "first-10-videos", name: "First ten videos", metric: "videos", threshold: 10,
    roleId: "12345678901234567", coins: 25, enabled: true
  });
  assert.equal(saved.threshold, 10);
  assert.equal(args.create.coins, 25);
  await assert.rejects(() => saveCreatorRewardMilestone(prisma, "guild-1", {
    key: "bad", name: "Bad", metric: "views", threshold: 0, coins: 0, enabled: true
  }), /Milestone metric|threshold/);
});

test("milestone coin grants are atomic with a unique grant record", async () => {
  const calls = [];
  const prisma = {
    $transaction: async (callback) => callback({
      creatorRewardGrant: { create: async ({ data }) => { calls.push(["grant", data]); return { id: "grant-1", ...data }; } },
      currencyAccount: { upsert: async (args) => { calls.push(["account", args]); } },
      currencyTransaction: { create: async (args) => { calls.push(["ledger", args]); } }
    })
  };
  const milestone = { id: "milestone-1", threshold: 5, roleId: null, coins: 50 };
  const result = await grantCreatorMilestone(prisma, { guildId: "guild-1", userId: "creator-1", milestone, metricValue: 5 });
  assert.equal(result.granted, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[2][1].data.type, "creator_milestone");
});

test("OAuth states are single-use and expire safely", async () => {
  let row;
  const prisma = {
    creatorOAuthState: {
      create: async ({ data }) => { row = { id: "state-1", ...data, usedAt: null }; return row; }
    },
    $transaction: async (callback) => callback({
      creatorOAuthState: {
        findUnique: async () => row,
        updateMany: async ({ where, data }) => {
          if (row.id !== where.id || row.usedAt !== null || row.expiresAt <= where.expiresAt.gt) return { count: 0 };
          row.usedAt = data.usedAt;
          return { count: 1 };
        }
      }
    })
  };
  await createCreatorOAuthState(prisma, {
    state: "random-state", guildId: "guild-1", userId: "creator-1",
    platform: "youtube", expiresAt: new Date("2030-01-01T00:00:00Z")
  });
  const consumed = await consumeCreatorOAuthState(prisma, "random-state", new Date("2029-01-01T00:00:00Z"));
  assert.equal(consumed.id, "state-1");
  assert.equal(await consumeCreatorOAuthState(prisma, "random-state", new Date("2029-01-01T00:00:00Z")), null);
});
