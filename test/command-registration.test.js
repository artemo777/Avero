import test from "node:test";
import assert from "node:assert/strict";
import { requireApplicationId } from "../src/bot/config.js";
import { getCommandDefinitions } from "../src/bot/command-registry.js";
import { commands } from "../src/bot/commands/index.js";

test("global command registration requires an application ID", () => {
  assert.throws(() => requireApplicationId({}), /DISCORD_CLIENT_ID/);
  assert.throws(() => requireApplicationId({ clientId: "  " }), /DISCORD_CLIENT_ID/);
  assert.equal(requireApplicationId({ clientId: "application-id" }), "application-id");
});


test("global Avero commands are limited to guild interaction contexts", () => {
  const definitions = getCommandDefinitions(commands);
  assert.ok(definitions.length > 0);
  for (const definition of definitions) {
    assert.deepEqual(definition.integration_types, [0], "/" + definition.name + " installation");
    assert.deepEqual(definition.contexts, [0], "/" + definition.name + " context");
  }
});
