import assert from "node:assert/strict";
import test from "node:test";
import { autoresponderCommand } from "../src/bot/commands/autoresponder.js";

test("autoresponder exposes only the dedicated panel subcommand", () => {
  assert.equal(autoresponderCommand.data.name, "autoresponder");
  assert.deepEqual(
    autoresponderCommand.data.options.map((option) => option.name),
    ["panel"]
  );
  assert.equal(autoresponderCommand.data.options[0].type, 1);
});
