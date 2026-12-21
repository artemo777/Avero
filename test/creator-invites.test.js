import test from "node:test";
import assert from "node:assert/strict";
import {
  warmCreatorInviteCache, handleCreatorInviteCreate, handleCreatorInviteDelete,
  handleCreatorMemberJoin
} from "../src/bot/creator-invites.js";

test("invite create/delete events keep a guild's attribution snapshot current", async () => {
  const guildId = "42345678901234567";
  const inviterId = "52345678901234567";
  const inviteA = { code: "existing", uses: 4, inviter: { id: inviterId } };
  const inviteB = { code: "new", uses: 0, inviter: { id: inviterId } };
  let current = new Map([[inviteA.code, inviteA]]);
  const guild = { id: guildId, invites: { fetch: async () => current } };
  await warmCreatorInviteCache({ guilds: { cache: new Map([[guildId, guild]]) } });
  assert.equal(handleCreatorInviteCreate({ ...inviteB, guild }), true);

  current = new Map([
    [inviteA.code, inviteA],
    [inviteB.code, { ...inviteB, uses: 1 }]
  ]);
  const prisma = {
    creatorApplication: { findFirst: async () => ({ id: "approved", inviteTrackingOptOut: false }) },
    creatorInviteAttribution: { create: async ({ data }) => ({ id: "attribution", ...data }), deleteMany: async () => ({ count: 0 }) }
  };
  const result = await handleCreatorMemberJoin({
    id: "62345678901234567",
    user: { bot: false },
    guild,
    joinedAt: new Date("2026-12-21T00:00:00.000Z")
  }, prisma);
  assert.equal(result.attributed, true);
  assert.equal(result.inviterId, inviterId);
  assert.equal(handleCreatorInviteDelete({ code: "new", guild }), true);
});
