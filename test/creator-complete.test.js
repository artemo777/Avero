import test from "node:test";
import assert from "node:assert/strict";
import { encryptCreatorToken, decryptCreatorToken } from "../src/db/creator-token-crypto.js";
import {
  createCreatorOAuthState, consumeCreatorOAuthState, grantCreatorMilestone,
  recordCreatorInviteAttribution, saveCreatorRewardMilestone, setCreatorInviteTrackingOptOut, revokeCreatorMilestone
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

import { handleCreatorMemberJoin, warmCreatorInviteCache } from "../src/bot/creator-invites.js";

test("invite attribution only records a unique invite usage increase", async () => {
  let uses = 2;
  const guild = {
    id: "guild-invite-test",
    invites: { fetch: async () => new Map([["code-a", { code: "code-a", uses, inviter: { id: "creator-a" } }]]) }
  };
  await warmCreatorInviteCache({ guilds: { cache: new Map([[guild.id, guild]]) } }, { warn() {} });
  uses = 3;
  let saved;
  const result = await handleCreatorMemberJoin({
    guild, id: "joined-member", user: { bot: false }, joinedAt: new Date()
  }, {
    creatorApplication: { findFirst: async () => ({ id: "approved-application" }) },
    creatorInviteAttribution: { create: async ({ data }) => { saved = data; return data; } }
  }, { warn() {} });
  assert.equal(result.attributed, true);
  assert.equal(saved.inviterId, "creator-a");
  assert.equal(saved.inviteCode, "code-a");
});

test("ambiguous invite deltas are not attributed", async () => {
  let usesA = 4, usesB = 7;
  const guild = {
    id: "guild-invite-ambiguous",
    invites: { fetch: async () => new Map([
      ["code-a", { code: "code-a", uses: usesA, inviter: { id: "creator-a" } }],
      ["code-b", { code: "code-b", uses: usesB, inviter: { id: "creator-b" } }]
    ]) }
  };
  await warmCreatorInviteCache({ guilds: { cache: new Map([[guild.id, guild]]) } }, { warn() {} });
  usesA++;
  usesB++;
  let writes = 0;
  const result = await handleCreatorMemberJoin({
    guild, id: "joined-member-2", user: { bot: false }
  }, { creatorInviteAttribution: { create: async () => { writes++; } } }, { warn() {} });
  assert.equal(result.attributed, false);
  assert.equal(result.reason, "ambiguous");
  assert.equal(writes, 0);
});

test("creator invite opt-out deletes stored attributions and updates the approved application", async () => {
  const calls = [];
  const application = { id: "application-1", inviteTrackingOptOut: false };
  const prisma = {
    $transaction: async (callback) => callback({
      creatorApplication: {
        findFirst: async () => application,
        update: async ({ data }) => { calls.push(["application", data]); Object.assign(application, data); }
      },
      creatorInviteAttribution: {
        deleteMany: async ({ where }) => { calls.push(["attributions", where]); return { count: 2 }; }
      }
    })
  };
  const result = await setCreatorInviteTrackingOptOut(prisma, "guild-1", "creator-1", true);
  assert.equal(result.updated, true);
  assert.equal(result.inviteTrackingOptOut, true);
  assert.deepEqual(calls[0], ["application", { inviteTrackingOptOut: true }]);
  assert.deepEqual(calls[1], ["attributions", { guildId: "guild-1", inviterId: "creator-1" }]);
});

test("reward revocation is idempotent and only reverses unspent coins", async () => {
  const grant = { id: "grant-1", coins: 100, roleId: "12345678901234567", roleGranted: true, revokedAt: null };
  let balance = 40;
  const calls = [];
  const prisma = {
    $transaction: async (callback) => callback({
      creatorRewardMilestone: { findUnique: async () => ({ id: "milestone-1" }) },
      creatorRewardGrant: {
        findUnique: async () => grant,
        updateMany: async ({ data }) => { Object.assign(grant, data); return { count: 1 }; },
        update: async ({ data }) => { Object.assign(grant, data); return grant; }
      },
      currencyAccount: {
        findUnique: async () => ({ balance }),
        update: async ({ data }) => { balance -= data.balance.decrement; calls.push(["balance", balance]); }
      },
      currencyTransaction: { create: async ({ data }) => calls.push(["ledger", data.amount]) }
    })
  };
  const result = await revokeCreatorMilestone(prisma, {
    guildId: "guild-1", userId: "creator-1", milestoneKey: "first-10-videos", reviewerId: "staff-1"
  });
  assert.equal(result.revoked, true);
  assert.equal(result.coinsReversed, 40);
  assert.equal(result.coinsNotRecovered, 60);
  assert.equal(balance, 0);
  assert.equal(grant.roleRevoked, false);
  assert.deepEqual(calls, [["balance", 0], ["ledger", -40]]);
});
