import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { aiCommand } from "../src/bot/commands/ai.js";

test("AI command exposes a native ask subcommand with a bounded question field", () => {
  assert.equal(aiCommand.data.name, "ai");
  assert.equal(aiCommand.data.options[0].name, "ask");
  assert.equal(aiCommand.data.options[0].options[0].name, "question");
  assert.equal(aiCommand.data.options[0].options[0].max_length, 1800);
});

test("AI command defers privately and passes the slash prompt to the shared assistant", async () => {
  const calls = [];
  const interaction = {
    user: { id: "discord-user-42" },
    options: { getString: (name, required) => {
      assert.equal(name, "question");
      assert.equal(required, true);
      return "  Help me understand slash commands.  ";
    } },
    deferReply: async (payload) => calls.push(["defer", payload]),
    editReply: async (payload) => calls.push(["edit", payload]),
    reply: async (payload) => calls.push(["reply", payload])
  };
  const catalogue = [{ data: { name: "help", description: "Help" } }];
  let aiArgs;
  await aiCommand.execute(interaction, {
    commands: catalogue,
    prisma: { marker: true },
    aiAnswer: async (args) => {
      aiArgs = args;
      return "Here is the explanation.";
    }
  });

  assert.deepEqual(calls[0], ["defer", { flags: MessageFlags.Ephemeral }]);
  assert.equal(aiArgs.prompt, "Help me understand slash commands.");
  assert.equal(aiArgs.userId, "discord-user-42");
  assert.equal(aiArgs.commands, catalogue);
  assert.deepEqual(calls[1], ["edit", {
    content: "✨ Here is the explanation.",
    allowedMentions: { parse: [] }
  }]);
});
