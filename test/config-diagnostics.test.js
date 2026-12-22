import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { updateCommandPermissionsPanel } from "../src/bot/command-permissions.js";
import { buildConfigPanel, buildDiagnosticsPanel, finishCreatorBoostSelection, getCreatorBoostChannelPermissionError, getLiveLeaderboardChannelPermissionError, selectedConfigUserId } from "../src/bot/commands/config.js";

test("diagnostics panel reports autoresponder health without progression systems", async () => {
  const prisma = { autoResponseRule: { count: async () => 4 } };
  const payload = await buildDiagnosticsPanel(prisma, "guild-1", "Test Server");
  const content = payload.components[0].toJSON().components.filter((part) => part.type === 10).map((part) => part.content).join("\n");
  assert.match(content, /Enabled autoresponder rules · 4/);
  assert.doesNotMatch(content, /ENGAUGE XP DELIVERY|ACTIVITY REWARDS|LEADERBOARDS/i);
});


test("config dashboard summarizes role bonuses and separates understandable settings sections", () => {
  const panel = buildConfigPanel({
    gamesEnabled: true, currencyEnabled: true, dailyReward: 100,
    workMinReward: 60, workMaxReward: 120, roleBonusRules: [{ roleId: "12345678901234567", coins: 25, gems: 2 }],
    profileName: "Avero", profileBio: "A friendly bot", profileTheme: "violet"
  }, "Test Server");
  const content = panel.components[0].toJSON().components
    .filter((part) => part.type === 10 || part.type === 9)
    .map((part) => part.type === 10 ? part.content : part.components.map((entry) => entry.content ?? "").join("\\n"))
    .join("\\n");
  assert.match(content, /SYSTEM STATUS/);
  assert.match(content, /DAILY ECONOMY/);
  assert.match(content, /1 custom reward and vote rule configured/);
  const componentIds = panel.components[0].toJSON().components.flatMap((part) =>
    part.type === 1 ? part.components.map((entry) => entry.custom_id) :
      part.type === 9 && part.accessory?.custom_id ? [part.accessory.custom_id] : []
  );
  assert.equal(new Set(componentIds).size, componentIds.length);
});


test("Creator Boost V2 selector acknowledges without editing its source message", async () => {
  const calls = [];
  const response = { flags: MessageFlags.IsComponentsV2, components: [{ type: "container" }] };
  const interaction = {
    deferred: false,
    replied: false,
    deferUpdate: async () => calls.push(["deferUpdate"]),
    followUp: async (payload) => calls.push(["followUp", payload])
  };

  await finishCreatorBoostSelection(interaction, response, "Creator Boost channel saved.");

  assert.equal(calls[0][0], "deferUpdate");
  assert.equal(calls[1][0], "followUp");
  assert.equal(calls[1][1].content, "Creator Boost channel saved.");
  assert.equal(calls[1][1].flags, MessageFlags.Ephemeral);
  assert.equal(calls[2][0], "followUp");
  assert.equal(calls[2][1].flags & MessageFlags.Ephemeral, MessageFlags.Ephemeral);
  assert.equal(calls[2][1].flags & MessageFlags.IsComponentsV2, MessageFlags.IsComponentsV2);
  assert.deepEqual(calls[2][1].components, response.components);
});

test("Creator Boost V2 selector reuses an existing acknowledgement", async () => {
  const calls = [];
  const response = { flags: MessageFlags.IsComponentsV2, components: [{ type: "container" }] };
  const interaction = {
    deferred: true,
    deferUpdate: async () => calls.push(["deferUpdate"]),
    followUp: async (payload) => calls.push(["followUp", payload])
  };

  await finishCreatorBoostSelection(interaction, response, "Creator Boost reviewer roles saved.");

  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], "followUp");
  assert.equal(calls[0][1].content, "Creator Boost reviewer roles saved.");
  assert.equal(calls[1][0], "followUp");
  assert.equal(calls[1][1].flags & MessageFlags.IsComponentsV2, MessageFlags.IsComponentsV2);
});


test("Creator Boost permission diagnostics report only effective channel permissions missing", () => {
  const permissions = new Set([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
  const channel = {
    name: "log-c-apps",
    permissionsFor: (member) => {
      assert.equal(member.id, "bot-member");
      return { has: (flag) => permissions.has(flag) };
    }
  };
  const error = getCreatorBoostChannelPermissionError(channel, { id: "bot-member" });
  assert.match(error, /Embed Links/);
  assert.match(error, /#log-c-apps/);
  assert.doesNotMatch(error, /View Channel, Send Messages/);
  assert.match(error, /channel's permission overrides/);
});

test("Creator Boost permission diagnostics pass when all effective permissions are granted", () => {
  const permissions = new Set([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks
  ]);
  const channel = { permissionsFor: () => ({ has: (flag) => permissions.has(flag) }) };
  assert.equal(getCreatorBoostChannelPermissionError(channel, { id: "bot-member" }), null);
});

test("Creator Boost permission diagnostics fail safely when effective permissions cannot be resolved", () => {
  const error = getCreatorBoostChannelPermissionError({ name: "staff-apps", permissionsFor: () => null }, {});
  assert.match(error, /View Channel, Send Messages, Embed Links/);
  assert.match(error, /#staff-apps/);
});


test("live leaderboard channel diagnostics report only effective missing permissions", () => {
  const permissions = new Set([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
  const channel = { name: "activity-board", permissionsFor: () => ({ has: (flag) => permissions.has(flag) }) };
  const error = getLiveLeaderboardChannelPermissionError(channel, { id: "bot" });
  assert.match(error, /Read Message History/);
  assert.match(error, /#activity-board/);
  assert.doesNotMatch(error, /View Channel, Send Messages/);
});

test("live leaderboard channel diagnostics pass when all effective permissions are granted", () => {
  const permissions = new Set([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory
  ]);
  const channel = { permissionsFor: () => ({ has: (flag) => permissions.has(flag) }) };
  assert.equal(getLiveLeaderboardChannelPermissionError(channel, { id: "bot" }), null);
});

test("user select interactions resolve the selected user from the users collection", () => {
  assert.equal(selectedConfigUserId({ users: { first: () => ({ id: "12345678901234567" }) } }), "12345678901234567");
  assert.equal(selectedConfigUserId({ values: ["22345678901234567"] }), "22345678901234567");
  assert.equal(selectedConfigUserId({ users: { first: () => undefined }, values: [] }), null);
});


test("legacy permission errors from a Components V2 panel are ephemeral follow-ups", async () => {
  const calls = [];
  const interaction = {
    message: { flags: { has: (flag) => flag === MessageFlags.IsComponentsV2 } },
    deferred: false,
    replied: false,
    async deferUpdate() { this.deferred = true; calls.push("deferUpdate"); },
    async followUp(payload) { calls.push(["followUp", payload]); },
    async editReply(payload) { calls.push(["editReply", payload]); },
    async update(payload) { calls.push(["update", payload]); }
  };
  await updateCommandPermissionsPanel(interaction, {
    content: "That role is unavailable.",
    components: []
  });
  assert.equal(calls[0], "deferUpdate");
  assert.equal(calls[1][0], "followUp");
  assert.equal(calls[1][1].content, "That role is unavailable.");
  assert.equal(calls[1][1].flags, MessageFlags.Ephemeral);
});

test("Components V2 permission panels can safely replace Components V2 messages", async () => {
  const calls = [];
  const interaction = {
    message: { flags: { has: (flag) => flag === MessageFlags.IsComponentsV2 } },
    deferred: true,
    async editReply(payload) { calls.push(payload); }
  };
  const payload = { flags: MessageFlags.IsComponentsV2, components: [{ type: 17 }] };
  await updateCommandPermissionsPanel(interaction, payload);
  assert.deepEqual(calls, [payload]);
});
