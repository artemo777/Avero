import test from "node:test";
import assert from "node:assert/strict";
import { helpCommand } from "../src/bot/commands/help.js";

test("help command renders its guide with collapsible sections and an overflow menu", async () => {
  let request;
  const interaction = {
    id: "123",
    token: "test-token",
    client: {
      rest: {
        post: async (route, options) => {
          request = { route, options };
          return { ok: true };
        }
      }
    }
  };

  await helpCommand.execute(interaction);
  const payload = request.options.body.data;
  const container = payload.components[0];
  const collapsible = container.components.find((component) => component.type === 24);
  const actionRow = container.components.find((component) => component.type === 1);
  const overflowMenu = actionRow.components[0];

  assert.equal(payload.flags, 1 << 15);
  assert.equal(collapsible.items.length, 5);
  assert.equal(overflowMenu.type, 25);
  assert.equal(overflowMenu.groups[0].components.length, 3);
  assert.ok(overflowMenu.groups[0].components.every((item) => item.type === 26 && item.custom_id));
});
