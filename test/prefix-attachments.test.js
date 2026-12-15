import assert from "node:assert/strict";
import test from "node:test";
import { parseCommandArguments } from "../src/bot/prefix-router.js";

const attachment = { id: "file-1", name: "photo.png" };
const message = {
  attachments: { size: 1, first: () => attachment },
  guild: { members: { cache: new Map() }, channels: { cache: new Map() }, roles: { cache: new Map() } }
};
const command = {
  data: { name: "convert", options: [
    { type: 1, name: "caption", description: "Caption", options: [
      { type: 11, name: "attachment", required: true },
      { type: 3, name: "text", required: true }
    ] }
  ] }
};

test("prefix parser accepts an attached file without consuming caption text", () => {
  const parsed = parseCommandArguments(command, ["caption", "Hello", "world"], message);
  assert.equal(parsed.options.getAttachment("attachment"), attachment);
  assert.equal(parsed.options.getString("text"), "Hello");
});

test("prefix parser requires an attachment when no file is attached", () => {
  assert.throws(() => parseCommandArguments(command, ["caption", "Hello"], { ...message, attachments: { size: 0, first: () => null } }), /attachment/);
});
