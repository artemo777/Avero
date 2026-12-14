import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { handleReputationModal, reputationCommand } from "../src/bot/commands/reputation.js";
import { setServerEmojis } from "../averoui/server-emojis.js";

function fakePrisma() {
  return {
    $transaction: async (operation) => operation({
      reputationCooldown: {
        upsert: async () => ({}),
        updateMany: async () => ({ count: 1 })
      },
      reputationVote: {
        create: async ({ data }) => ({ id: "vote-1", ...data }),
        count: async () => 0,
        findMany: async () => []
      }
    }),
    guildSettings: {
      findUnique: async () => ({ roleBonusRules: [] }),
      upsert: async ({ create }) => create
    },
    reputationVote: {
      groupBy: async () => [{ value: 1, _count: { _all: 1 } }]
    }
  };
}

function interactionFor({ userId = "11111111111111111", memberExists = true, userIdOption = "22222222222222222", type = "positive", action = "give", beforeFetch = null } = {}) {
  const replies = [];
  const calls = [];
  const target = {
    id: "22222222222222222",
    username: "Target",
    globalName: "Target",
    bot: false,
    displayAvatarURL: () => "https://cdn.discordapp.com/avatars/22222222222222222/avatar.png",
    toString() { return "<@" + this.id + ">"; }
  };
  const invokingUser = {
    id: userId,
    username: "Giver",
    globalName: "Giver",
    displayAvatarURL: () => "https://cdn.discordapp.com/avatars/11111111111111111/avatar.png",
    toString() { return "<@" + this.id + ">"; }
  };
  const interaction = {
    deferred: false,
    replied: false,
    guildId: "33333333333333333",
    user: invokingUser,
    guild: {
      members: {
        fetch: async (id) => {
          beforeFetch?.();
          return memberExists && id === target.id ? { user: target } : null;
        }
      }
    },
    client: { users: { fetch: async (id) => {
      beforeFetch?.();
      return id === target.id ? target : null;
    } } },
    options: {
      getSubcommand: () => action,
      getUser: () => null,
      getString: (name) => ({
        user_id: userIdOption,
        type,
        reason: type === "negative" ? "Clear and factual reason" : null
      })[name] ?? null
    },
    deferReply: async (options) => { calls.push(["deferReply", options]); interaction.deferred = true; },
    editReply: async (payload) => { calls.push(["editReply", payload]); replies.push(payload); },
    reply: async (payload) => { calls.push(["reply", payload]); replies.push(payload); },
    followUp: async (payload) => { calls.push(["followUp", payload]); replies.push(payload); }
  };
  return { interaction, replies, calls, target };
}

test("reputation slash give acknowledges privately before fetching the target", async () => {
  const { interaction, replies, calls } = interactionFor({
    beforeFetch: () => assert.equal(interaction.deferred, true)
  });
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  assert.equal(calls[0][0], "deferReply");
  assert.equal(calls[0][1].flags, MessageFlags.Ephemeral);
  assert.equal(replies.length, 1);
  assert.ok(replies[0].embeds?.length);
  assert.deepEqual(replies[0].allowedMentions, { users: ["22222222222222222"] });
});

test("reputation slash give reports a missing server member by editing the deferred reply", async () => {
  const { interaction, replies, calls } = interactionFor({ memberExists: false });
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  assert.equal(replies.length, 1);
  assert.equal(replies[0].content, "That account is not a member of this server.");
  assert.equal(calls.some(([name]) => name === "reply"), false);
});

test("reputation slash give reports invalid user IDs without editing a nonexistent reply", async () => {
  const { interaction, replies, calls } = interactionFor({ userIdOption: "not-a-discord-id" });
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  assert.equal(replies.length, 1);
  assert.match(replies[0].content, /valid Discord user ID/);
  assert.equal(calls.some(([name]) => name === "reply"), false);
});

test("negative reputation modal acknowledges before member and database work", async () => {
  const calls = [];
  const target = {
    id: "22222222222222222", username: "Target", globalName: "Target", bot: false,
    toString() { return "<@" + this.id + ">"; }
  };
  const interaction = {
    deferred: false,
    customId: "avero-rep|negative-submit|22222222222222222",
    guildId: "33333333333333333",
    user: { id: "11111111111111111", toString() { return "<@11111111111111111>"; } },
    fields: { getTextInputValue: () => "Clear and factual reason" },
    guild: { members: { fetch: async () => {
      assert.equal(interaction.deferred, true);
      return { user: target };
    } } },
    deferReply: async (options) => { calls.push(["deferReply", options]); interaction.deferred = true; },
    editReply: async (payload) => calls.push(["editReply", payload])
  };
  await handleReputationModal(interaction, fakePrisma());
  assert.equal(calls[0][0], "deferReply");
  assert.equal(calls[0][1].flags, MessageFlags.Ephemeral);
  assert.equal(calls[1][0], "editReply");
  assert.match(calls[1][1].content, /Negative reputation recorded/);
});

test("reputation panel buttons use the dedicated animated Avero emojis", async () => {
  setServerEmojis([
    { id: "15730000000000001", name: "avero_thumbs_up", animated: true, available: true },
    { id: "15730000000000002", name: "avero_thumbs_down", animated: true, available: true },
    { id: "15730000000000003", name: "avero_heart", animated: true, available: true }
  ]);
  const { interaction, replies } = interactionFor({ action: "profile", userIdOption: null });
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  const buttons = replies[0].components[0].components.map((button) => button.toJSON());
  assert.equal(buttons[0].emoji.id, "15730000000000001");
  assert.equal(buttons[1].emoji.id, "15730000000000002");
  assert.equal(buttons[2].emoji.name, "🕘");
  assert.equal(buttons[0].emoji.animated, true);
  assert.equal(buttons[1].emoji.animated, true);
  setServerEmojis([]);
});
