import test from "node:test";
import assert from "node:assert/strict";
import { helpCommand } from "../src/bot/commands/help.js";
import { AVERO_PERMISSION_COMMANDS } from "../src/bot/command-permissions.js";
import { commands } from "../src/bot/commands/index.js";

function collectText(node, output = []) {
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, output);
    return output;
  }
  if (!node || typeof node !== "object") return output;
  if (typeof node.content === "string") output.push(node.content);
  for (const child of node.components ?? []) collectText(child, output);
  for (const item of node.items ?? []) collectText(item, output);
  for (const group of node.groups ?? []) collectText(group, output);
  if (node.component) collectText(node.component, output);
  return output;
}

test("help guide uses message replies for prefix interactions without an interaction token", async () => {
  let payload;
  await helpCommand.execute({
    token: "",
    reply: async (value) => { payload = value; }
  });
  assert.equal(payload.flags & (1 << 15), 1 << 15);
  assert.ok(Array.isArray(payload.components));
  assert.equal(payload.components[0].type, 17);
});

test("help Components V2 guide lists every registered slash command", async () => {
  const calls = [];
  const interaction = {
    id: "12345678901234567",
    token: "interaction-token",
    client: {
      rest: {
        post: async (route, options) => {
          calls.push({ route, options });
          return { ok: true };
        }
      }
    }
  };

  await helpCommand.execute(interaction);

  assert.equal(calls.length, 1);
  const callback = calls[0].options.body;
  assert.equal(callback.type, 4);
  assert.equal(callback.data.flags & (1 << 15), 1 << 15);
  const commandNames = commands.map((command) => command.data.name).sort();
  assert.deepEqual([...AVERO_PERMISSION_COMMANDS].sort(), commandNames, "permission catalog must match registered slash commands");
  const guideText = collectText(callback.data.components).join("\\n");
  const missing = AVERO_PERMISSION_COMMANDS.filter((name) => !guideText.includes("/" + name));
  assert.deepEqual(missing, [], "the help guide must cover the complete slash-command catalog");
});
