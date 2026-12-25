import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { handleReputationModal, handleReputationPrefix, reputationCommand } from "../src/bot/commands/reputation.js";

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
  assert.equal(calls[0][1].flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
  assert.equal(replies.length, 1);
  assert.ok((replies[0].flags & MessageFlags.IsComponentsV2) !== 0);
  assert.equal(replies[0].embeds, undefined);
  assert.deepEqual(replies[0].allowedMentions, { parse: [] });
  const panel = replies[0].components[0].toJSON();
  const text = panel.components.filter((part) => part.type === 10).map((part) => part.content).join("\n");
  assert.match(text, /<@22222222222222222>/);
});

test("reputation slash give reports a missing server member by editing the deferred reply", async () => {
  const { interaction, replies, calls } = interactionFor({ memberExists: false });
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  assert.equal(replies.length, 1);
  const text = replies[0].components[0].toJSON().components.filter((part) => part.type === 10).map((part) => part.content).join("\\n");
  assert.match(text, /not a member of this server/);
  assert.equal(calls.some(([name]) => name === "reply"), false);
});

test("reputation slash give reports invalid user IDs without editing a nonexistent reply", async () => {
  const { interaction, replies, calls } = interactionFor({ userIdOption: "not-a-discord-id" });
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  assert.equal(replies.length, 1);
  const text = replies[0].components[0].toJSON().components.filter((part) => part.type === 10).map((part) => part.content).join("\\n");
  assert.match(text, /valid Discord user ID/);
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
  assert.equal(calls[0][1].flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
  assert.equal(calls[1][0], "editReply");
  assert.ok((calls[1][1].flags & MessageFlags.IsComponentsV2) !== 0);
  assert.deepEqual(calls[1][1].allowedMentions, { parse: [] });
  const panel = calls[1][1].components[0].toJSON();
  const text = panel.components.filter((part) => part.type === 10).map((part) => part.content).join("\n");
  assert.match(text, /Reputation recorded/);
  assert.match(text, /<@22222222222222222>/);
});

test("reputation profile uses a compact AveroUI panel with no-ping member mentions", async () => {
  const { interaction, replies } = interactionFor({ action: "profile", userIdOption: null });
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  const response = replies[0];
  assert.ok((response.flags & MessageFlags.IsComponentsV2) !== 0);
  assert.deepEqual(response.allowedMentions, { parse: [] });
  const panel = response.components[0].toJSON();
  assert.equal(panel.type, 17);
  const buttons = panel.components.filter((part) => part.type === 1).flatMap((row) => row.components);
  assert.deepEqual(buttons.map((button) => button.label), ["Give positive", "Give negative", "History"]);
});

test("prefix reputation confirmation displays mentions without notifying either member", async () => {
  const { target } = interactionFor();
  let response;
  const author = { id: "11111111111111111", bot: false, toString() { return "<@" + this.id + ">"; } };
  const member = { id: target.id, user: target, toString() { return target.toString(); } };
  const message = {
    guildId: "33333333333333333",
    author,
    content: "+rep <@" + target.id + ">",
    member: { roles: { cache: new Map() } },
    guild: { ownerId: author.id, members: { fetch: async () => member } },
    reply: async (payload) => { response = payload; }
  };
  const handled = await handleReputationPrefix(message, fakePrisma());
  assert.equal(handled, true);
  assert.ok(Array.isArray(response.components));
  const rendered = JSON.stringify(response.components.map((component) => component.toJSON()));
  assert.match(rendered, /<@11111111111111111>/);
  assert.match(rendered, /<@22222222222222222>/);
  assert.deepEqual(response.allowedMentions, { parse: [] });
});
