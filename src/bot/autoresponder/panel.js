import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ModalBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle
} from "discord.js";
import { THEME } from "../../../averoui/theme.js";
import { getFlaticonEmoji } from "../../../averoui/server-emojis.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import {
  createAutoResponseRule, deleteAutoResponseRule, getAutoResponseLogs, getAutoResponseStats,
  listAutoResponseMilestones, listAutoResponseRules, removeAutoResponseMilestone,
  toggleAutoResponseMilestone, upsertAutoResponseMilestone,
  updateAutoResponseRule
} from "../../db/autoresponder-repository.js";
import { MESSAGE_MILESTONE_MAX, MESSAGE_MILESTONE_STEP, isValidMessageMilestone } from "./milestones.js";

const PREFIX = "avero-autoresponder|";
const MATCHES = ["exact", "contains", "starts_with", "ends_with", "attachment", "user_mention", "bot_mention"];
const RESPONSES = ["text", "embed", "reply", "random", "dm"];
const input = (id, label, value, style = TextInputStyle.Short, required = false, max = 1000) => {
  const field = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max);
  if (value !== undefined && value !== null && String(value).length) field.setValue(String(value).slice(0, max));
  return new ActionRowBuilder().addComponents(field);
};
const canManage = (i) => Boolean(i.memberPermissions?.has("ManageGuild") || i.memberPermissions?.has("Administrator"));
const fail = (message) => ({ content: message, flags: MessageFlags.Ephemeral });

function validatePanelRule(data) {
  const name = String(data.name ?? "").trim();
  const responseContent = String(data.responseContent ?? "").trim();
  const trigger = String(data.trigger ?? "").trim();
  if (!name || name.length > 50) throw new RangeError("Rule names must contain 1–50 characters.");
  if (!responseContent || responseContent.length > 1800) throw new RangeError("Responses must contain 1–1,800 characters.");
  if (!MATCHES.includes(data.matchType)) throw new TypeError("Choose a supported match type.");
  if (!RESPONSES.includes(data.responseType)) throw new TypeError("Choose a supported response type.");
  if (["exact", "contains", "starts_with", "ends_with"].includes(data.matchType) && !trigger) throw new TypeError("This match type requires trigger text.");
  if (trigger.length > 200) throw new RangeError("Trigger text can contain up to 200 characters.");
  if (data.responseType === "random" && String(responseContent).split(/\s*\|\|\s*/).filter(Boolean).length < 2) throw new TypeError("Random responses need at least two choices separated by ||.");
  return { ...data, name, responseContent, trigger };
}

function panel(title, description, sections, buttons) {
  return gamePayload(createGamePanel({
    title: getFlaticonEmoji("megaphone", "📣") + " " + title,
    eyebrow: "AVERO / AUTOMATION",
    description, sections, buttons,
    color: THEME.colors.primary,
    footer: "MANAGE SERVER REQUIRED • SERVER-SCOPED AUTOMATION",
    separators: true
  }));
}
export async function buildAutoresponderPanel(prisma, guildId, guildName) {
  const [rules, milestones, stats] = await Promise.all([
    listAutoResponseRules(prisma, guildId, { force: true }),
    listAutoResponseMilestones(prisma, guildId),
    getAutoResponseStats(prisma, guildId)
  ]);
  const ruleLines = rules.length ? rules.slice(0, 10).map((r, n) =>
    (n + 1) + ". **" + r.name + "** · " + (r.enabled ? "🟢 Enabled" : "⏸️ Paused") +
    "\n" + r.matchType.replaceAll("_", " ") + " → " + r.responseType +
    " · Priority " + r.priority + " · ID: " + r.id
  ) : ["No response rules yet. Select **Add rule** to create your first one."];
  const milestoneLines = Array.from({ length: MESSAGE_MILESTONE_MAX / MESSAGE_MILESTONE_STEP }, (_, i) => {
    const threshold = (i + 1) * MESSAGE_MILESTONE_STEP;
    const found = milestones.find((m) => m.threshold === threshold);
    return (found?.enabled ? "🟢" : found ? "⏸️" : "⚪") + " " + threshold.toLocaleString("en-US") + " messages" +
      (found ? " · " + (found.enabled ? "Enabled" : "Paused") : " · Not configured");
  });
  return panel("Autoresponder", "**" + guildName + "**\nManage automatic replies, response rules, activity, and member message milestones from this panel.", [
    "**RESPONSE RULES · " + rules.length + "/50**\n" + ruleLines.join("\n\n"),
    "**MESSAGE MILESTONES · 5,000–100,000**\n" + milestoneLines.join("\n"),
    "**ACTIVITY**\n" + stats.total.toLocaleString("en-US") + " successful responses total · " + stats.recent.toLocaleString("en-US") + " in the last 24 hours",
    "**SUPPORTED FEATURES**\nExact / contains / starts with / ends with · attachments and mentions · text, embed, reply, random, and DM responses · placeholders · channel and role filters · priority · cooldowns · auto-delete · milestone previews."
  ], [
    { customId: PREFIX + "add", label: "Add rule", style: ButtonStyle.Success },
    { customId: PREFIX + "manage", label: "Manage rules", style: ButtonStyle.Primary },
    { customId: PREFIX + "milestones", label: "Milestones", style: ButtonStyle.Secondary },
    { customId: PREFIX + "logs", label: "Activity logs", style: ButtonStyle.Secondary },
    { customId: PREFIX + "refresh", label: "Refresh panel", style: ButtonStyle.Secondary }
  ]);
}
function ruleModal(rule = null) {
  const modal = new ModalBuilder().setCustomId(PREFIX + "rule-save|" + (rule?.id ?? "new"))
    .setTitle(rule ? "Edit response rule" : "Add response rule");
  modal.addComponents(
    input("name", "Rule name", rule?.name ?? "", TextInputStyle.Short, true, 50),
    input("trigger", "Trigger text (blank for attachment/mention)", rule?.trigger ?? "", TextInputStyle.Short, false, 200),
    input("response", "Response (random choices separated by ||)", rule?.responseContent ?? "", TextInputStyle.Paragraph, true, 1800),
    input("match_type", "Match type (see /autoresponder guide)", rule?.matchType ?? "contains", TextInputStyle.Short, true, 30),
    input("response_type", "Response type (see /autoresponder guide)", rule?.responseType ?? "text", TextInputStyle.Short, true, 20)
  );
  return modal;
}
function advancedRuleModal(rule) {
  const modal = new ModalBuilder().setCustomId(PREFIX + "advanced-save|" + rule.id).setTitle("Advanced rule settings");
  modal.addComponents(
    input("cooldown", "Server cooldown in seconds", rule.cooldownSeconds, TextInputStyle.Short, true, 6),
    input("user_cooldown", "Per-user cooldown in seconds", rule.perUserCooldownSeconds, TextInputStyle.Short, true, 6),
    input("priority", "Priority (-100 to 100)", rule.priority, TextInputStyle.Short, true, 4),
    input("delete_after", "Delete response after seconds (0 = off)", rule.deleteAfterSeconds, TextInputStyle.Short, true, 6),
    input("behavior", "case_sensitive=true; stop_on_match=true", "case_sensitive=" + rule.caseSensitive + "; stop_on_match=" + rule.stopOnMatch, TextInputStyle.Short, true, 100)
  );
  return modal;
}
function filterRuleModal(rule) {
  const modal = new ModalBuilder().setCustomId(PREFIX + "filters-save|" + rule.id).setTitle("Channel and role filters");
  modal.addComponents(
    input("allowed_channels", "Allowed channel IDs (comma-separated)", (rule.allowedChannelIds ?? []).join(", "), TextInputStyle.Short, false, 1000),
    input("ignored_channels", "Ignored channel IDs (comma-separated)", (rule.ignoredChannelIds ?? []).join(", "), TextInputStyle.Short, false, 1000),
    input("allowed_roles", "Allowed role IDs (comma-separated)", (rule.allowedRoleIds ?? []).join(", "), TextInputStyle.Short, false, 1000),
    input("ignored_roles", "Ignored role IDs (comma-separated)", (rule.ignoredRoleIds ?? []).join(", "), TextInputStyle.Short, false, 1000)
  );
  return modal;
}
function milestoneModal(entry = null) {
  const modal = new ModalBuilder().setCustomId(PREFIX + "milestone-save")
    .setTitle(entry ? "Edit message milestone" : "Set message milestone");
  modal.addComponents(
    input("threshold", "Threshold (5000, 10000, ... 100000)", entry?.threshold ?? "", TextInputStyle.Short, true, 6),
    input("response", "Announcement text (supports milestone placeholders)", entry?.responseContent ?? "", TextInputStyle.Paragraph, true, 1800)
  );
  return modal;
}
export async function handleAutoresponderPanelButton(i, prisma) {
  if (!i.customId?.startsWith(PREFIX)) return false;
  if (!i.guildId || !canManage(i)) { await i.reply(fail("You need **Manage Server** to manage autoresponder settings.")); return true; }
  const action = i.customId.slice(PREFIX.length);
  if (action === "add") { await i.showModal(ruleModal()); return true; }
  if (action === "refresh") {
    await i.deferUpdate();
    await i.editReply(await buildAutoresponderPanel(prisma, i.guildId, i.guild.name));
    return true;
  }
  if (action === "manage") {
    const rules = await listAutoResponseRules(prisma, i.guildId, { force: true });
    if (!rules.length) { await i.reply(fail("There are no rules to manage yet. Use **Add rule** first.")); return true; }
    const menu = new StringSelectMenuBuilder().setCustomId(PREFIX + "rule-action").setPlaceholder("Choose a rule and action").setMinValues(1).setMaxValues(1)
      .addOptions(rules.slice(0, 25).map((r) => ({ label: r.name.slice(0, 100), description: (r.enabled ? "Enabled" : "Paused") + " · " + r.matchType, value: r.id })));
    await i.reply({ content: "Select a rule to edit, toggle, preview, or delete.", components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "milestones") {
    const entries = await listAutoResponseMilestones(prisma, i.guildId);
    const menu = new StringSelectMenuBuilder().setCustomId(PREFIX + "milestone-action").setPlaceholder("Choose a configured milestone").setMinValues(1).setMaxValues(1)
      .addOptions(entries.length ? entries.slice(0, 25).map((m) => ({ label: m.threshold.toLocaleString("en-US") + " messages", description: m.enabled ? "Enabled" : "Paused", value: String(m.threshold) })) : [{ label: "No milestones configured", value: "none", description: "Use Set milestone to create one", default: true }]);
    await i.reply({ content: "Manage message celebrations, or create a new threshold.", components: [
      new ActionRowBuilder().addComponents(menu),
      new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(PREFIX + "milestone-add").setLabel("Set milestone").setStyle(ButtonStyle.Success))
    ], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "milestone-add") { await i.showModal(milestoneModal()); return true; }
  if (action === "logs") {
    const logs = await getAutoResponseLogs(prisma, i.guildId, 10);
    const body = logs.length ? logs.map((x) => "<t:" + Math.floor(x.createdAt.getTime() / 1000) + ":R> · " + x.status + " · rule " + x.ruleId + " · <@" + x.userId + "> · <#" + x.channelId + ">").join("\n") : "No autoresponder executions logged yet.";
    await i.reply(fail("## Recent autoresponder activity\n" + body));
    return true;
  }
  return true;
}
export async function handleAutoresponderPanelSelect(i, prisma) {
  if (!i.customId?.startsWith(PREFIX)) return false;
  if (!i.guildId || !canManage(i)) { await i.reply(fail("You need **Manage Server** to manage autoresponder settings.")); return true; }
  const [kind] = i.customId.slice(PREFIX.length).split("|");
  const selected = i.values?.[0];
  if (kind === "rule-action") {
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((r) => r.id === selected);
    if (!rule) { await i.reply(fail("That rule no longer exists.")); return true; }
    const actions = new StringSelectMenuBuilder().setCustomId(PREFIX + "rule-do|" + rule.id).setPlaceholder("Choose an action").setMinValues(1).setMaxValues(1).addOptions([
      { label: "Edit rule", value: "edit" }, { label: rule.enabled ? "Pause rule" : "Enable rule", value: "toggle" },
      { label: "Preview response", value: "test" }, { label: "Advanced settings", value: "advanced" }, { label: "Channel & role filters", value: "filters" }, { label: "Delete rule", value: "remove" }
    ]);
    await i.reply({ content: "**" + rule.name + "** · " + rule.id, components: [new ActionRowBuilder().addComponents(actions)], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "rule-do") {
    const [, ruleId] = i.customId.slice(PREFIX.length).split("|");
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((r) => r.id === ruleId);
    if (!rule) { await i.reply(fail("That rule no longer exists.")); return true; }
    if (selected === "edit") { await i.showModal(ruleModal(rule)); return true; }
    if (selected === "advanced") { await i.showModal(advancedRuleModal(rule)); return true; }
    if (selected === "filters") { await i.showModal(filterRuleModal(rule)); return true; }
    if (selected === "toggle") {
      await updateAutoResponseRule(prisma, i.guildId, ruleId, { enabled: !rule.enabled });
      await i.reply(fail("Rule **" + rule.name + "** " + (rule.enabled ? "paused." : "enabled.")));
    } else if (selected === "remove") {
      await deleteAutoResponseRule(prisma, i.guildId, ruleId);
      await i.reply(fail("Rule **" + rule.name + "** deleted."));
    } else {
      await i.reply(fail("## Preview · " + rule.name + "\n" + (rule.responseType === "random" ? rule.randomResponses[0] : rule.responseContent) + "\n\nPreview only — no message was sent."));
    }
    return true;
  }
  if (kind === "milestone-action") {
    if (selected === "none") { await i.reply(fail("No configured milestones yet.")); return true; }
    const threshold = Number(selected);
    const entry = (await listAutoResponseMilestones(prisma, i.guildId)).find((m) => m.threshold === threshold);
    if (!entry) { await i.reply(fail("That milestone no longer exists.")); return true; }
    const menu = new StringSelectMenuBuilder().setCustomId(PREFIX + "milestone-do|" + threshold).setPlaceholder("Choose an action").setMinValues(1).setMaxValues(1).addOptions([
      { label: "Edit announcement", value: "edit" }, { label: entry.enabled ? "Pause milestone" : "Enable milestone", value: "toggle" },
      { label: "Delete milestone", value: "remove" }, { label: "Preview announcement", value: "test" }
    ]);
    await i.reply({ content: "**" + threshold.toLocaleString("en-US") + " message milestone**", components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "milestone-do") {
    const threshold = Number(i.customId.slice(PREFIX.length).split("|")[1]);
    const entry = (await listAutoResponseMilestones(prisma, i.guildId)).find((m) => m.threshold === threshold);
    if (!entry) { await i.reply(fail("That milestone no longer exists.")); return true; }
    if (selected === "edit") { await i.showModal(milestoneModal(entry)); return true; }
    if (selected === "toggle") {
      await toggleAutoResponseMilestone(prisma, i.guildId, threshold, !entry.enabled);
      await i.reply(fail("Milestone " + threshold.toLocaleString("en-US") + " " + (entry.enabled ? "paused." : "enabled.")));
    } else if (selected === "remove") {
      await removeAutoResponseMilestone(prisma, i.guildId, threshold);
      await i.reply(fail("Milestone " + threshold.toLocaleString("en-US") + " deleted."));
    } else {
      await i.reply(fail("## Preview · " + threshold.toLocaleString("en-US") + " messages\n" + entry.responseContent + "\n\nPreview only — no message was sent."));
    }
    return true;
  }
  return true;
}
export async function handleAutoresponderPanelModal(i, prisma) {
  if (!i.customId?.startsWith(PREFIX)) return false;
  if (!i.guildId || !canManage(i)) { await i.reply(fail("You need **Manage Server** to save autoresponder settings.")); return true; }
  const [action, id] = i.customId.slice(PREFIX.length).split("|");
  if (action === "rule-save") {
    const data = {
      name: i.fields.getTextInputValue("name").trim(),
      trigger: i.fields.getTextInputValue("trigger").trim(),
      responseContent: i.fields.getTextInputValue("response").trim(),
      matchType: i.fields.getTextInputValue("match_type").trim(),
      responseType: i.fields.getTextInputValue("response_type").trim(),
      cooldownSeconds: 2, perUserCooldownSeconds: 5, priority: 0, deleteAfterSeconds: 0,
      caseSensitive: false, stopOnMatch: true, allowedChannelIds: [], ignoredChannelIds: [], allowedRoleIds: [], ignoredRoleIds: []
    };
    if (!MATCHES.includes(data.matchType) || !RESPONSES.includes(data.responseType)) throw new TypeError("Use one of the listed match and response types.");
    if (data.responseType === "random") data.randomResponses = data.responseContent.split(/\s*\|\|\s*/).filter(Boolean).slice(0, 10);
    const valid = validatePanelRule(data);
    if (id === "new") {
      if ((await listAutoResponseRules(prisma, i.guildId, { force: true })).length >= 50) throw new RangeError("This server has reached the 50-rule limit.");
      await createAutoResponseRule(prisma, i.guildId, valid);
      await i.reply(fail("Created **" + valid.name + "**. Open **Manage rules** to edit filters, cooldowns, priority, and other advanced settings."));
    } else {
      const current = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((r) => r.id === id);
      if (!current) throw new Error("That rule no longer exists.");
      await updateAutoResponseRule(prisma, i.guildId, id, {
        ...valid,
        cooldownSeconds: current.cooldownSeconds,
        perUserCooldownSeconds: current.perUserCooldownSeconds,
        priority: current.priority,
        deleteAfterSeconds: current.deleteAfterSeconds,
        caseSensitive: current.caseSensitive,
        stopOnMatch: current.stopOnMatch,
        allowedChannelIds: current.allowedChannelIds,
        ignoredChannelIds: current.ignoredChannelIds,
        allowedRoleIds: current.allowedRoleIds,
        ignoredRoleIds: current.ignoredRoleIds,
        randomResponses: data.randomResponses ?? []
      });
      await i.reply(fail("Updated **" + valid.name + "**."));
    }
    return true;
  }
  if (action === "advanced-save" || action === "filters-save") {
    const current = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((r) => r.id === id);
    if (!current) throw new Error("That rule no longer exists.");
    const updates = {};
    if (action === "advanced-save") {
      const number = (field, min, max) => {
        const raw = i.fields.getTextInputValue(field).trim();
        const value = Number(raw);
        if (!/^\\d+$/.test(raw) && !(field === "priority" && /^-?\\d+$/.test(raw))) throw new RangeError(field + " must be a whole number.");
        if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(field + " is outside its allowed range.");
        return value;
      };
      updates.cooldownSeconds = number("cooldown", 0, 86400);
      updates.perUserCooldownSeconds = number("user_cooldown", 0, 86400);
      updates.priority = number("priority", -100, 100);
      updates.deleteAfterSeconds = number("delete_after", 0, 86400);
      const behavior = i.fields.getTextInputValue("behavior").toLowerCase();
      const caseMatch = behavior.match(/case_sensitive\\s*=\\s*(true|false)/);
      const stopMatch = behavior.match(/stop_on_match\\s*=\\s*(true|false)/);
      if (!caseMatch || !stopMatch) throw new TypeError("Behavior must include case_sensitive=true/false and stop_on_match=true/false.");
      updates.caseSensitive = caseMatch[1] === "true";
      updates.stopOnMatch = stopMatch[1] === "true";
    } else {
      const ids = (field) => {
        const raw = i.fields.getTextInputValue(field).trim();
        const values = [...new Set(raw.split(/[\\s,]+/).filter(Boolean))];
        if (values.length > 50 || values.some((value) => !/^\\d{17,20}$/.test(value))) throw new TypeError(field + " must contain up to 50 valid Discord IDs.");
        return values;
      };
      updates.allowedChannelIds = ids("allowed_channels");
      updates.ignoredChannelIds = ids("ignored_channels");
      updates.allowedRoleIds = ids("allowed_roles");
      updates.ignoredRoleIds = ids("ignored_roles");
    }
    await updateAutoResponseRule(prisma, i.guildId, id, updates);
    await i.reply(fail("Saved advanced settings for **" + current.name + "**."));
    return true;
  }
  if (action === "milestone-save") {
    const threshold = Number(i.fields.getTextInputValue("threshold").trim());
    const response = i.fields.getTextInputValue("response").trim();
    if (!isValidMessageMilestone(threshold)) throw new RangeError("Choose a milestone from 5,000 to 100,000 in steps of 5,000.");
    if (!response || response.length > 1800) throw new RangeError("Enter an announcement between 1 and 1,800 characters.");
    await upsertAutoResponseMilestone(prisma, i.guildId, threshold, response);
    await i.reply(fail("Saved the **" + threshold.toLocaleString("en-US") + "-message** celebration. It is enabled."));
    return true;
  }
  return false;
}
