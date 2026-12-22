import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { acknowledgeComponentUpdate, acknowledgeProfileCommand } from "../src/bot/interaction-ack.js";

test("component interactions are acknowledged before work and map updates to edits", async () => {
  const calls = [];
  const interaction = {
    deferred: false,
    replied: false,
    customId: "avero|user|shop",
    message: { flags: { has: () => false } },
    async deferUpdate() { calls.push("deferUpdate"); this.deferred = true; },
    async followUp(payload) { calls.push(["followUp", payload]); },
    async editReply(payload) { calls.push(["editReply", payload]); },
    isButton() { return true; }
  };
  const acknowledged = await acknowledgeComponentUpdate(interaction);
  assert.deepEqual(calls, ["deferUpdate"]);
  await acknowledged.reply({ content: "private error" });
  await acknowledged.update({ content: "updated panel" });
  assert.deepEqual(calls, [
    "deferUpdate",
    ["followUp", { content: "private error" }],
    ["editReply", { content: "updated panel" }]
  ]);
  assert.equal(acknowledged.customId, interaction.customId);
  assert.equal(acknowledged.isButton(), true);
});

test("legacy status updates from a Components V2 dashboard become ephemeral follow-ups", async () => {
  const calls = [];
  const interaction = {
    message: { flags: { has: (flag) => flag === MessageFlags.IsComponentsV2 } },
    async deferUpdate() { calls.push("deferUpdate"); },
    async followUp(payload) { calls.push(["followUp", payload]); },
    async editReply(payload) { calls.push(["editReply", payload]); }
  };
  const acknowledged = await acknowledgeComponentUpdate(interaction);
  await acknowledged.update({ content: "A permission is missing.", components: [] });
  assert.deepEqual(calls, [
    "deferUpdate",
    ["followUp", { content: "A permission is missing.", components: [], flags: MessageFlags.Ephemeral }]
  ]);
});

test("V2 panels clear legacy fields when replacing a legacy picker message", async () => {
  const calls = [];
  const interaction = {
    message: { flags: { has: () => false } },
    async deferUpdate() { calls.push("deferUpdate"); },
    async followUp(payload) { calls.push(["followUp", payload]); },
    async editReply(payload) { calls.push(["editReply", payload]); }
  };
  const acknowledged = await acknowledgeComponentUpdate(interaction);
  const panel = { flags: MessageFlags.IsComponentsV2, components: [{ type: 17 }] };
  await acknowledged.editReply(panel);
  assert.deepEqual(calls, [
    "deferUpdate",
    ["editReply", { ...panel, content: null, embeds: [], attachments: [] }]
  ]);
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
