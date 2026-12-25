import test from "node:test";
import assert from "node:assert/strict";
import { ChannelType, MessageFlags, PermissionFlagsBits } from "discord.js";
import { buildConfigPanel, buildDiagnosticsPanel, finishCreatorBoostSelection, getCreatorBoostChannelPermissionError, handleConfigButton } from "../src/bot/commands/config.js";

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
  const container = panel.components[0].toJSON?.() ?? panel.components[0];
  const collapsible = container.components.find((part) => part.type === 24);
  assert.ok(collapsible);
  const labels = collapsible.items.map((item) => item.label);
  assert.deepEqual(labels, ["System & economy", "Rewards & activity", "Roles & permissions", "Creator Boost", "Server identity", "Avero intro message", "Diagnostics"]);
  const content = collapsible.items.flatMap((item) => item.components)
    .filter((part) => part.type === 10).map((part) => part.content).join("\\n");
  assert.match(content, /SYSTEM STATUS/);
  assert.match(content, /DAILY ECONOMY/);
  assert.match(content, /1 custom reward and vote rule configured/);
  const ids = collapsible.items.flatMap((item) => item.components)
    .filter((part) => part.type === 1).flatMap((row) => row.components.map((entry) => entry.custom_id));
  assert.equal(ids.length, 16);
  assert.equal(new Set(ids).size, ids.length);
});


test("Creator Boost application picker accepts only standard text channels", async () => {
  const calls = [];
  const interaction = {
    customId: "avero-config|creator-boost-application-channel",
    guildId: "12345678901234567",
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.Administrator },
    reply: async (payload) => calls.push(payload)
  };
  await handleConfigButton(interaction, {});
  const menu = calls[0].components[0].toJSON().components[0];
  assert.deepEqual(menu.channel_types, [ChannelType.GuildText]);
});

test("Creator Boost showcase picker allows text and announcement channels", async () => {
  const calls = [];
  const interaction = {
    customId: "avero-config|creator-boost-showcase-channel",
    guildId: "12345678901234567",
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.Administrator },
    reply: async (payload) => calls.push(payload)
  };
  await handleConfigButton(interaction, {});
  const menu = calls[0].components[0].toJSON().components[0];
  assert.deepEqual(menu.channel_types, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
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
