import test from "node:test";
import assert from "node:assert/strict";
import { commands } from "../src/bot/commands/index.js";
import { registerSlashCommands } from "../src/bot/register-slash-commands.js";

test("the complete command catalogue registers globally at startup", async () => {
  const calls = [];
  const rest = {
    async put(route, options) {
      calls.push({ method: "PUT", route, body: options.body });
      return options.body.map((command, index) => ({ id: String(index + 1), name: command.name }));
    },
    async get() {
      calls.push({ method: "GET" });
      return [];
    },
    async delete(route) {
      calls.push({ method: "DELETE", route });
    }
  };
  const routes = {
    applicationCommands: (clientId) => "/applications/" + clientId + "/commands",
    applicationGuildCommands: (clientId, guildId) => "/applications/" + clientId + "/guilds/" + guildId + "/commands",
    applicationGuildCommand: (clientId, guildId, commandId) => "/applications/" + clientId + "/guilds/" + guildId + "/commands/" + commandId
  };
  const result = await registerSlashCommands({
    config: { token: "test-token", clientId: "123456789" },
    commands,
    rest,
    routes
  });

  assert.equal(commands.length, 28);
  assert.equal(result.registeredCount, 28);
  assert.equal(result.legacyDuplicatesRemoved, 0);
  assert.equal(calls[0].method, "PUT");
  assert.equal(calls[0].body.length, 28);
  const admin = calls[0].body.find((command) => command.name === "admin");
  assert.ok(admin, "the /admin root command is included");
  assert.ok(admin.options.some((option) => option.type === 1 && option.name === "emojis"),
    "the /admin emojis subcommand is included in the published definition");
  assert.equal(calls.length, 1);
});

test("global registration requires the Discord application ID", async () => {
  await assert.rejects(
    registerSlashCommands({
      config: { token: "test-token" },
      commands,
      rest: { put: async () => [] }
    }),
    /DISCORD_CLIENT_ID is required/
  );
});
