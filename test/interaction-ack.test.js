import test from "node:test";
import assert from "node:assert/strict";
import { acknowledgeComponentUpdate, acknowledgeProfileCommand } from "../src/bot/interaction-ack.js";

test("component interactions are acknowledged before work and map updates to edits", async () => {
  const calls = [];
  const interaction = {
    deferred: false,
    replied: false,
    customId: "avero|user|shop",
    async deferUpdate() { calls.push("deferUpdate"); this.deferred = true; },
    async followUp(payload) { calls.push(["followUp", payload]); },
    async editReply(payload) { calls.push(["editReply", payload]); },
    isButton() { return true; }
  };
  const acknowledged = await acknowledgeComponentUpdate(interaction);
  assert.deepEqual(calls, ["deferUpdate"]);
  await acknowledged.reply({ content: "private error" });
  await acknowledged.update({ content: "updated panel" });
  await acknowledged.deferUpdate();
  assert.deepEqual(calls, [
    "deferUpdate",
    ["followUp", { content: "private error" }],
    ["editReply", { content: "updated panel" }]
  ]);
  assert.equal(acknowledged.customId, interaction.customId);
  assert.equal(acknowledged.isButton(), true);
});

test("component acknowledgement does not defer an already acknowledged interaction twice", async () => {
  const calls = [];
  const interaction = {
    deferred: true,
    replied: false,
    async deferUpdate() { calls.push("deferUpdate"); },
    async followUp() {},
    async editReply() {}
  };
  const acknowledged = await acknowledgeComponentUpdate(interaction);
  await acknowledged.deferUpdate();
  assert.deepEqual(calls, []);
});

test("component acknowledgement rejects missing interaction objects", async () => {
  await assert.rejects(acknowledgeComponentUpdate(null), /component interaction/);
});

test("profile command is acknowledged before work and prevents duplicate deferral", async () => {
  const calls = [];
  const interaction = {
    deferred: false,
    replied: false,
    async deferReply(options) { calls.push(["deferReply", options]); this.deferred = true; },
    async editReply(payload) { calls.push(["editReply", payload]); },
    async followUp(payload) { calls.push(["followUp", payload]); },
    async reply(payload) { calls.push(["reply", payload]); }
  };
  const flags = 64;
  const acknowledged = await acknowledgeProfileCommand(interaction, flags);
  await acknowledged.deferReply();
  await acknowledged.reply({ content: "private validation" });
  await acknowledged.editReply({ content: "success" });
  assert.deepEqual(calls, [
    ["deferReply", { flags }],
    ["editReply", { content: "private validation" }],
    ["editReply", { content: "success" }]
  ]);
  assert.equal(acknowledged.deferred, true);
});

for (const [label, typeMethod] of [
  ["string", "isStringSelectMenu"],
  ["channel", "isChannelSelectMenu"],
  ["role", "isRoleSelectMenu"],
  ["user", "isUserSelectMenu"]
]) {
  test(typeMethod + " selections use the shared acknowledgement and edit path", async () => {
    const calls = [];
    const interaction = {
      deferred: false,
      replied: false,
      customId: "avero-config-select|test",
      values: ["selected-id"],
      async deferUpdate() { calls.push("deferUpdate"); this.deferred = true; },
      async followUp(payload) { calls.push(["followUp", payload]); },
      async editReply(payload) { calls.push(["editReply", payload]); },
      [typeMethod]() { return true; }
    };
    const acknowledged = await acknowledgeComponentUpdate(interaction);
    await acknowledged.update({ content: label + " selection handled" });
    assert.deepEqual(calls, [
      "deferUpdate",
      ["editReply", { content: label + " selection handled" }]
    ]);
    assert.equal(acknowledged.customId, interaction.customId);
    assert.deepEqual(acknowledged.values, ["selected-id"]);
    assert.equal(acknowledged[typeMethod](), true);
  });
}
