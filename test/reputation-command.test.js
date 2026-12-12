import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { reputationCommand } from "../src/bot/commands/reputation.js";

function fakePrisma() {
  return {
    $transaction: async (operation) => operation({
      reputationCooldown: {
        upsert: async () => ({}),
        updateMany: async () => ({ count: 1 })
      },
      reputationVote: {
        create: async ({ data }) => ({ id: "vote-1", ...data })
      }
    })
  };
}

function interactionFor({ userId = "11111111111111111", memberUser = null, memberExists = true } = {}) {
  const replies = [];
  const target = memberUser ?? {
    id: "22222222222222222",
    username: "Target",
    globalName: "Target",
    bot: false,
    toString() { return "<@" + this.id + ">"; }
  };
  const invokingUser = {
    id: userId,
    username: "Giver",
    globalName: "Giver",
    toString() { return "<@" + this.id + ">"; }
  };
  return {
    replies,
    interaction: {
      guildId: "33333333333333333",
      user: invokingUser,
      guild: {
        members: {
          fetch: async (id) => memberExists && id === target.id ? { user: target } : null
        }
      },
      client: { users: { fetch: async (id) => id === target.id ? target : null } },
      options: {
        getSubcommand: () => "give",
        getUser: (name) => name === "member" ? null : null,
        getString: (name) => ({
          user_id: target.id,
          type: "positive",
          reason: null
        })[name] ?? null
      },
      deferReply: async () => {},
      editReply: async (payload) => replies.push(payload),
      reply: async (payload) => replies.push(payload)
    }
  };
}

test("reputation slash give accepts the documented user_id target fallback", async () => {
  const { interaction, replies } = interactionFor();
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  assert.equal(replies.length, 1);
  assert.ok(replies[0].embeds?.length);
  assert.deepEqual(replies[0].allowedMentions, { users: ["22222222222222222"] });
});

test("reputation slash give reports when the selected account is not in this server", async () => {
  const { interaction, replies } = interactionFor({ memberExists: false });
  await reputationCommand.execute(interaction, { prisma: fakePrisma() });
  assert.equal(replies.length, 1);
  assert.equal(replies[0].content, "That account is not a member of this server.");
  assert.equal(replies[0].flags, MessageFlags.Ephemeral);
});
