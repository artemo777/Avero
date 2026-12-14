import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { collectionsCommand } from "../src/bot/commands/collections.js";

test("collections command renders route-linked set progress for a global member", async () => {
  let response;
  const unlockedTitles = new Map();
  const prisma = {
    currencyPurchase: {
      findMany: async ({ where }) => {
        assert.deepEqual(where, { guildId: "__avero_global__", userId: "user-1" });
        return [{ itemId: "archive_key" }, { itemId: "library_card" }, { itemId: "field_notebook" }];
      }
    },
    currencyTransaction: { groupBy: async () => [] },
    currencyAccount: { findUnique: async () => ({ dailyStreak: 0 }) },
    memberTitle: {
      findMany: async () => [...unlockedTitles.values()],
      findUnique: async ({ where }) => unlockedTitles.get(where.guildId_userId_titleId.titleId) ?? null,
      create: async ({ data }) => {
        const title = { ...data };
        unlockedTitles.set(data.titleId, title);
        return title;
      }
    }
  };
  await collectionsCommand.execute({
    guildId: "guild-1",
    user: { id: "user-1", username: "Ada" },
    options: { getUser: () => null },
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
  }, { prisma });

  const panel = response.components[0].toJSON();
  const text = panel.components.flatMap((component) =>
    component.type === 10 ? [component.content] :
    component.type === 9 ? component.components.map((part) => part.content) : []
  ).join("\n");
  assert.match(text, /The Collection Atlas/);
  assert.match(text, /1 \/ 3 themed sets completed/);
  assert.match(text, /The Archive Protocol/);
  assert.match(text, /Archive Keeper · Unlocked/);
  assert.match(text, /Neon Circuit/);
  assert.equal(response.embeds, undefined);
});

test("collections command rejects direct messages privately", async () => {
  let response;
  await collectionsCommand.execute({
    guildId: null,
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
  }, { prisma: {} });
  assert.deepEqual(response, {
    content: "Avero collection sets are available inside a server.",
    flags: MessageFlags.Ephemeral
  });
});
