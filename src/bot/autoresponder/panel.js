import {
  ActionRowBuilder, ButtonStyle, ChannelSelectMenuBuilder, LabelBuilder, MessageFlags, ModalBuilder,
  RoleSelectMenuBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder
} from "discord.js";
import { THEME } from "../../../averoui/theme.js";
import { getFlaticonEmoji } from "../../../averoui/server-emojis.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import {
  createAutoResponseRule, deleteAutoResponseRule, getAutoResponseLogs, getAutoResponseStats,
  listAutoResponseMilestones, listAutoResponseRules, removeAutoResponseMilestone,
  toggleAutoResponseMilestone, upsertAutoResponseMilestone, updateAutoResponseRule
} from "../../db/autoresponder-repository.js";
import { isValidMessageMilestone } from "./milestones.js";
import {
  decodeAutoResponseContent, deleteAutoResponseMedia, encodeAutoResponseContent,
  saveAutoResponseUpload
} from "./media.js";

const PREFIX = "avero-autoresponder|";
const MATCHES = ["exact", "contains", "starts_with", "ends_with", "attachment", "user_message", "user_mention", "bot_mention"];
const RESPONSES = ["text", "embed", "reply", "mention", "random", "dm"];
const MATCH_LABELS = Object.freeze({
  exact: "Exact phrase", contains: "Contains text", starts_with: "Starts with",
  ends_with: "Ends with", attachment: "Any attachment", user_message: "Specific member sends a message", user_mention: "Specific member is mentioned", bot_mention: "Avero mention"
});
const RESPONSE_LABELS = Object.freeze({
  text: "Text message", embed: "Rich embed", reply: "Reply to the message",
  mention: "Mention the member", random: "Random response", dm: "Send a direct message"
});
const input = (id, label, value, style = TextInputStyle.Short, required = false, max = 1000) => {
  const field = new TextInputBuilder().setCustomId(id).setStyle(style).setRequired(required).setMaxLength(max);
  if (value !== undefined && value !== null && String(value).length) field.setValue(String(value).slice(0, max));
  return new LabelBuilder().setLabel(label).setTextInputComponent(field);
};
const canManage = (i) => Boolean(i.memberPermissions?.has("ManageGuild") || i.memberPermissions?.has("Administrator"));

function panel(title, description, sections = [], buttons = [], selectMenus = []) {
  return {
    ...gamePayload(createGamePanel({
      title: getFlaticonEmoji("megaphone", "📣") + " " + title,
      eyebrow: "AVERO / AUTOMATION",
      description, sections, buttons, selectMenus,
      color: THEME.colors.primary,
      footer: "MANAGE SERVER REQUIRED • SERVER-SCOPED AUTOMATION",
      separators: true
    })),
    allowedMentions: { parse: [] }
  };
}
function selectMenu(customId, placeholder, options) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder)
      .setMinValues(1).setMaxValues(1).addOptions(options)
  );
}
function ruleSummary(rule) {
  const decoded = decodeAutoResponseContent(rule.responseContent);
  return [
    "**" + rule.name + "** · " + (rule.enabled ? "🟢 Enabled" : "⏸️ Paused"),
    "Trigger: " + (MATCH_LABELS[rule.matchType] ?? rule.matchType) + (rule.trigger ? " · " + rule.trigger : ""),
    "Response: " + (RESPONSE_LABELS[rule.responseType] ?? rule.responseType) + (decoded.media ? " · 📎 Media attached" : ""),
    "Priority " + rule.priority + " · Rule ID " + rule.id
  ].join("\n");
}
export function validatePanelRule(data) {
  const name = String(data.name ?? "").trim();
  const responseContent = String(data.responseContent ?? "").trim();
  const trigger = String(data.trigger ?? "").trim();
  if (!name || name.length > 50) throw new RangeError("Rule names must contain 1–50 characters.");
  if (responseContent.length > 1800) throw new RangeError("Response text can contain up to 1,800 characters.");
  if (!responseContent && !data.mediaAttached && data.responseType !== "mention") throw new TypeError("Add response text or attach an image, GIF, or video.");
  if (!MATCHES.includes(data.matchType)) throw new TypeError("Choose a supported trigger type from the menu.");
  if (!RESPONSES.includes(data.responseType)) throw new TypeError("Choose a supported response format from the menu.");
  if (["exact", "contains", "starts_with", "ends_with"].includes(data.matchType) && !trigger) {
    throw new TypeError("This trigger needs a Trigger value. Choose an attachment or mention trigger to leave it blank.");
  }
  if (trigger.length > 200) throw new RangeError("Trigger text can contain up to 200 characters.");
  if (data.responseType === "random") {
    const choices = responseContent.split(/\s*\|\|\s*/).filter(Boolean);
    if (choices.length < 2) throw new TypeError("Random responses need at least two choices separated with ||.");
    if (choices.length > 10) throw new RangeError("Random responses support up to 10 choices.");
  }
  return { ...data, name, responseContent, trigger };
}

export async function buildAutoresponderPanel(prisma, guildId, guildName) {
  const [rules, milestones, stats] = await Promise.all([
    listAutoResponseRules(prisma, guildId, { force: true }),
    listAutoResponseMilestones(prisma, guildId),
    getAutoResponseStats(prisma, guildId)
  ]);
  const enabled = rules.filter((rule) => rule.enabled).length;
  const ruleLines = rules.length ? rules.slice(0, 8).map((rule, index) =>
    (index + 1) + ". **" + rule.name + "** · " + (rule.enabled ? "🟢 On" : "⏸️ Paused") +
    " · " + (MATCH_LABELS[rule.matchType] ?? rule.matchType) + " → " + (RESPONSE_LABELS[rule.responseType] ?? rule.responseType)
  ) : ["No rules yet. Select **Create a rule** to build your first automatic response."];
  const milestoneCount = milestones.filter((entry) => entry.enabled).length;
  return panel("Autoresponder", "**" + guildName + "**\nA guided workspace for automatic replies. Start with a trigger and response, then add filters and timing only if you need them.", [
    "**RULES**\n" + rules.length + " of 50 created · " + enabled + " enabled\n" + ruleLines.join("\n"),
    "**MESSAGE MILESTONES**\n" + milestoneCount + " active · " + milestones.length + " configured · thresholds from 5,000 to 100,000 messages",
    "**ACTIVITY**\n" + stats.total.toLocaleString("en-US") + " successful replies · " + stats.recent.toLocaleString("en-US") + " in the last 24 hours",
    "**WHAT YOU CAN BUILD**\nKeyword and phrase triggers, mentions, attachment triggers, Markdown messages, embeds, replies, random variants, DMs, image/GIF/video attachments, channel and role filters, cooldowns, priority, and auto-delete."
  ], [
    { customId: PREFIX + "add", label: "Create a rule", style: ButtonStyle.Success },
    { customId: PREFIX + "manage", label: "Manage rules", style: ButtonStyle.Primary },
    { customId: PREFIX + "milestones", label: "Milestones", style: ButtonStyle.Secondary },
    { customId: PREFIX + "logs", label: "Activity", style: ButtonStyle.Secondary },
    { customId: PREFIX + "refresh", label: "Refresh", style: ButtonStyle.Secondary }
  ]);
}

function ruleMatchPanel(ruleId = "new", currentMatch = "contains") {
  const options = MATCHES.map((value) => ({
    label: MATCH_LABELS[value],
    value,
    description: value === "attachment" ? "Runs when a member uploads a file."
      : value === "user_message" ? "Runs only when the selected member sends a message."
        : value === "user_mention" ? "Runs only when the selected member is mentioned."
        : value === "bot_mention" ? "Runs when a member mentions Avero."
          : "Checks the message text.",
    default: value === currentMatch
  }));
  return panel(ruleId === "new" ? "Create a rule · 1 of 2" : "Edit rule · 1 of 2",
    "## Choose what starts the response\nPick one trigger. Member triggers let you select a server member, paste their user ID, or paste their @mention.",
    ["**Trigger types**\n• Exact phrase — the whole message must match.\n• Contains text — the phrase can appear anywhere.\n• Starts / ends with — checks the beginning or end.\n• Member sends a message — only messages from your selected member trigger it.\n• Member is mentioned — only a mention of your selected member triggers it.\n• Avero mention — runs when someone mentions Avero.\n• Attachment — runs when a file is uploaded."],
    [{ customId: PREFIX + "cancel", label: "Back to autoresponder", style: ButtonStyle.Secondary }],
    [selectMenu(PREFIX + "rule-match|" + ruleId, "Step 1 · Choose a trigger", options)]
  );
}
function memberTargetPanel(ruleId, purpose, matchType = "user_mention", responseType = "text") {
  const options = [
    { label: "Select a server member", value: "select", description: "Pick them from Discord's member list." },
    { label: "Enter a user ID", value: "id", description: "Paste their numeric Discord ID." },
    { label: "Paste a mention", value: "mention", description: "Paste their @mention, like <@123456789012345678>." }
  ];
  const isMessageTrigger = purpose === "trigger" && matchType === "user_message";
  return panel(purpose === "trigger"
    ? (isMessageTrigger ? "Choose who can trigger this rule" : "Choose who must be mentioned")
    : "Choose who to mention",
    purpose === "trigger"
      ? (isMessageTrigger
        ? "Pick how to identify the member. Only messages sent by that exact member will trigger this rule."
        : "Pick how to identify the member. Avero only triggers when that exact member is mentioned.")
      : "Pick how to identify the member Avero should mention in its response.",
    ["**Three equivalent options**\n• Select member — choose them from the server list.\n• User ID — paste their numeric ID.\n• Mention — paste their Discord mention."],
    [{ customId: PREFIX + "cancel", label: "Cancel", style: ButtonStyle.Secondary }],
    [selectMenu(PREFIX + "rule-member-mode|" + ruleId + "|" + purpose + "|" + matchType + "|" + responseType, "How do you want to choose the member?", options)]
  );
}
function memberTargetInputModal(ruleId, purpose, matchType, responseType, mode) {
  const modal = new ModalBuilder()
    .setCustomId(PREFIX + "member-target-save|" + ruleId + "|" + purpose + "|" + matchType + "|" + responseType)
    .setTitle(purpose === "trigger" ? "Set mention trigger member" : "Set response mention member");
  modal.addLabelComponents(input("member_target", mode === "mention" ? "Discord member mention" : "Discord user ID",
    "", TextInputStyle.Short, true, 32));
  return modal;
}
function normalizeMemberTarget(value) {
  const raw = String(value ?? "").trim();
  const match = raw.match(/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/);
  return match?.[1] ?? match?.[2] ?? "";
}
function ruleResponsePanel(ruleId, matchType, currentResponse = "text", mentionTarget = "") {
  const options = RESPONSES.map((value) => ({
    label: RESPONSE_LABELS[value], value, default: value === currentResponse,
    description: value === "random" ? "Choose one of up to 10 response variations."
      : value === "dm" ? "Send the response privately to the member."
        : value === "embed" ? "Use a clean Discord embed layout."
          : value === "reply" ? "Reply directly to the triggering message."
          : value === "mention" ? "Mention the member who triggered this rule."
            : "Send a normal channel message."
  }));
  if (["user_mention", "user_message"].includes(matchType) && !mentionTarget) {
    return memberTargetPanel(ruleId, "trigger", matchType, currentResponse);
  }
  return panel("Create a rule · 2 of 2", "**Trigger selected:** " + MATCH_LABELS[matchType] +
    "\n\n## Choose how Avero should respond\nAdd optional text and/or one image, GIF, or video (up to 8 MB). A media-only response is allowed—text is not required when you attach a file. The response supports Discord Markdown and placeholders.",
    ["**Response formats**\n• Text: Welcome, {user}! sends a normal message.\n• Reply: responds to the triggering message.\n• Mention member: tags the person who triggered the rule.\n• Embed: places your text in a rich card.\n• Random: Hi! || Welcome back! picks one option.\n• DM: sends the response privately."],
    [{ customId: PREFIX + "cancel", label: "Cancel", style: ButtonStyle.Secondary }],
    [selectMenu(PREFIX + "rule-response|" + ruleId + "|" + matchType + "|" + (mentionTarget || ""), "Step 2 · Choose a response format", options)]
  );
}

export function ruleModal(ruleId, matchType, responseType, rule = null, mentionTarget = "") {
  const decoded = rule ? decodeAutoResponseContent(rule.responseContent) : { content: "", media: null };
  const label = (name, description, component) => ({
    type: 18, label: name, description: String(description ?? "").slice(0, 100), component
  });
  const text = (customId, style, maxLength, required, value) => ({
    type: 4, custom_id: customId, style, min_length: 0, max_length: maxLength, required,
    ...(value ? { value: String(value).slice(0, maxLength) } : {})
  });
  const contentLabel = responseType === "random" ? "Response variations" : "Response message";
  const contentDescription = responseType === "random"
    ? "Enter 2–10 options separated by ||. Example: Hello! || Welcome back!"
    : "Optional. Example: Welcome, {user}! Supports Markdown and placeholders like {username}, {server}, and {channel}.";
  return {
    custom_id: PREFIX + "rule-save|" + ruleId + "|" + matchType + "|" + responseType + "|" + mentionTarget,
    title: rule ? "Edit autoresponder rule" : "Create autoresponder rule",
    components: [
      label("Rule name", "Internal label to help you recognize this rule. Example: Welcome message.", text("name", 1, 50, true, rule?.name ?? "")),
      label("Trigger phrase", ["exact", "contains", "starts_with", "ends_with"].includes(matchType)
        ? "Type the words to watch for. Example: hello or need help."
        : matchType === "user_mention" ? "The selected member. Only messages mentioning them trigger this rule."
          : matchType === "user_message" ? "The selected member. Only their messages trigger this rule."
            : matchType === "bot_mention" ? "No value needed. Runs only when someone mentions Avero." : "No value needed. Runs when a member uploads an attachment.",
        text("trigger", 1, 200, false, rule?.trigger ?? "")),
      label(contentLabel, contentDescription, text("response", 2, 1800, false, decoded.content)),
      label("Image / GIF / video (optional)", "Attach media to include it with the response. Example: a welcome GIF. Max 8 MB.",
        { type: 19, custom_id: "media", min_values: 0, max_values: 1, required: false, file_types: ["image", "video", ".gif"] })
    ]
  };
}

function advancedRuleModal(rule) {
  const modal = new ModalBuilder().setCustomId(PREFIX + "advanced-save|" + rule.id).setTitle("Advanced rule settings");
  modal.addLabelComponents(
    input("cooldown", "Global cooldown seconds (0 = off)", rule.cooldownSeconds, TextInputStyle.Short, true, 6),
    input("user_cooldown", "Per-member cooldown seconds (0 = off)", rule.perUserCooldownSeconds, TextInputStyle.Short, true, 6),
    input("priority", "Priority (-100 to 100)", rule.priority, TextInputStyle.Short, true, 4),
    input("delete_after", "Auto-delete reply seconds (0 = off)", rule.deleteAfterSeconds, TextInputStyle.Short, true, 6)
  );
  return modal;
}
export function parseMessageMilestoneThreshold(rawValue) {
  const raw = String(rawValue ?? "").trim();
  if (!/^(?:\d{1,6}|\d{1,3}(?:,\d{3})+)$/.test(raw)) {
    throw new RangeError("Enter a whole message count, such as 5,000 or 100,000.");
  }
  const threshold = Number(raw.replace(/,/g, ""));
  if (!isValidMessageMilestone(threshold)) {
    throw new RangeError("Choose a milestone from 5,000 to 100,000 in steps of 5,000.");
  }
  return threshold;
}

function milestoneModal(entry = null) {
  const modal = new ModalBuilder().setCustomId(PREFIX + "milestone-save")
    .setTitle(entry ? "Edit message milestone" : "Set message milestone");
  modal.addLabelComponents(
    input("threshold", "Threshold (5,000 to 100,000)", entry?.threshold?.toLocaleString("en-US") ?? "", TextInputStyle.Short, true, 7),
    input("response", "Announcement text (Markdown supported)", entry?.responseContent ?? "", TextInputStyle.Paragraph, true, 1800)
  );
  return modal;
}

function manageRulesPanel(rules) {
  if (!rules.length) return panel("Manage rules", "There are no response rules yet. Create one to get started.", [], [
    { customId: PREFIX + "add", label: "Create a rule", style: ButtonStyle.Success },
    { customId: PREFIX + "home", label: "Back", style: ButtonStyle.Secondary }
  ]);
  const options = rules.slice(0, 25).map((rule) => ({
    label: rule.name.slice(0, 100),
    description: (rule.enabled ? "Enabled" : "Paused") + " · " + (MATCH_LABELS[rule.matchType] ?? rule.matchType),
    value: rule.id
  }));
  const note = rules.length > 25 ? "\nShowing the first 25 rules. The server limit is 50." : "";
  return panel("Manage rules", "Select a rule to edit its response, pause it, preview it, or open advanced settings." + note, [
    "**Configured rules · " + rules.length + "/50**\n" + rules.slice(0, 8).map((rule) => "• " + rule.name + " · " + (rule.enabled ? "On" : "Paused")).join("\n")
  ], [{ customId: PREFIX + "home", label: "Back to overview", style: ButtonStyle.Secondary }],
  [selectMenu(PREFIX + "rule-action", "Choose a rule to manage", options)]);
}
function ruleActionsPanel(rule) {
  const decoded = decodeAutoResponseContent(rule.responseContent);
  const options = [
    { label: "Edit trigger and response", value: "edit" },
    { label: rule.enabled ? "Pause this rule" : "Enable this rule", value: "toggle" },
    { label: "Preview response", value: "test" },
    { label: "Channel and role filters", value: "filters" },
    { label: "Advanced timing and priority", value: "advanced" },
    ...(decoded.media ? [{ label: "Remove attached media", value: "remove-media" }] : []),
    { label: "Delete rule", value: "remove" }
  ];
  return panel("Rule settings", ruleSummary(rule) + "\n\nChoose one action below. Advanced settings are optional; the default rule works without changing them.", [],
    [{ customId: PREFIX + "manage", label: "Back to rules", style: ButtonStyle.Secondary }],
    [selectMenu(PREFIX + "rule-do|" + rule.id, "Choose an action", options)]);
}
function advancedSettingsPanel(rule) {
  const caseOptions = [
    { label: "Ignore capitalization", value: "false", default: !rule.caseSensitive },
    { label: "Match capitalization exactly", value: "true", default: rule.caseSensitive }
  ];
  const flowOptions = [
    { label: "Stop after this rule matches", value: "true", default: rule.stopOnMatch },
    { label: "Continue checking later rules", value: "false", default: !rule.stopOnMatch }
  ];
  return panel("Advanced settings", "**" + rule.name + "**\nOptional behavior controls. Your basic trigger and response keep working with the defaults.",
    [
      "**Timing and order**\nGlobal cooldown: " + rule.cooldownSeconds + "s · Per-member cooldown: " + rule.perUserCooldownSeconds +
      "s · Priority: " + rule.priority + " · Auto-delete: " + rule.deleteAfterSeconds + "s",
      "**Match behavior**\nCase-sensitive: " + (rule.caseSensitive ? "On" : "Off") +
      " · Stop after match: " + (rule.stopOnMatch ? "On" : "Off")
    ],
    [
      { customId: PREFIX + "advanced-edit|" + rule.id, label: "Edit timing and priority", style: ButtonStyle.Primary },
      { customId: PREFIX + "rule-action-back|" + rule.id, label: "Back to rule", style: ButtonStyle.Secondary }
    ],
    [
      selectMenu(PREFIX + "advanced-toggle|" + rule.id + "|caseSensitive", "Capitalization", caseOptions),
      selectMenu(PREFIX + "advanced-toggle|" + rule.id + "|stopOnMatch", "Rule order", flowOptions)
    ]);
}
const FILTER_FIELDS = Object.freeze({
  allowedChannelIds: { label: "Allowed channels", kind: "channel", empty: "All channels" },
  ignoredChannelIds: { label: "Ignored channels", kind: "channel", empty: "No channels ignored" },
  allowedRoleIds: { label: "Allowed roles", kind: "role", empty: "All roles" },
  ignoredRoleIds: { label: "Ignored roles", kind: "role", empty: "No roles ignored" }
});

export function isAutoresponderPanelModalAction(action, field) {
  return action === "milestone-add" ||
    action === "advanced-edit" ||
    (action === "filter-open" && FILTER_FIELDS[field]?.kind === "channel");
}
function filterSummary(rule) {
  return [
    "Allowed channels: " + (rule.allowedChannelIds.length ? rule.allowedChannelIds.map((id) => "<#" + id + ">").join(", ") : "All"),
    "Ignored channels: " + (rule.ignoredChannelIds.length ? rule.ignoredChannelIds.map((id) => "<#" + id + ">").join(", ") : "None"),
    "Allowed roles: " + (rule.allowedRoleIds.length ? rule.allowedRoleIds.map((id) => "<@&" + id + ">").join(", ") : "All"),
    "Ignored roles: " + (rule.ignoredRoleIds.length ? rule.ignoredRoleIds.map((id) => "<@&" + id + ">").join(", ") : "None")
  ];
}
function ruleFiltersPanel(rule) {
  const buttons = Object.entries(FILTER_FIELDS).map(([field, config]) => ({
    customId: PREFIX + "filter-open|" + rule.id + "|" + field,
    label: config.label,
    style: ButtonStyle.Primary
  }));
  buttons.push({ customId: PREFIX + "rule-action-back|" + rule.id, label: "Back to rule", style: ButtonStyle.Secondary });
  return panel("Channel and role filters", "**" + rule.name + "**\nChoose one filter to edit. The current selections are shown below. Each filter has its own picker so it remains visible on mobile.",
    [filterSummary(rule).join("\n")], buttons);
}
function channelFilterModal(rule, field) {
  const config = FILTER_FIELDS[field];
  const input = new TextInputBuilder().setCustomId("channel_ids").setStyle(TextInputStyle.Paragraph)
    .setRequired(false).setMaxLength(500).setPlaceholder("123456789012345678, 234567890123456789");
  return new ModalBuilder().setCustomId(PREFIX + "filter-channel-save|" + rule.id + "|" + field)
    .setTitle(config.label).addLabelComponents(new LabelBuilder().setLabel("Channel IDs")
      .setDescription("Paste up to 25 channel IDs, separated by commas or new lines. Leave blank to clear.")
      .setTextInputComponent(input));
}
function ruleFilterPickerPanel(rule, field) {
  const config = FILTER_FIELDS[field];
  if (!config) throw new TypeError("That filter is not supported.");
  const customId = PREFIX + "filter|" + rule.id + "|" + field;
  const picker = config.kind === "channel"
    ? new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId(customId)
      .setPlaceholder("Select up to 25 channels").setMinValues(1).setMaxValues(25))
    : new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId(customId)
      .setPlaceholder("Select up to 25 roles").setMinValues(1).setMaxValues(25));
  return panel(config.label, "**" + rule.name + "**\nSelect up to 25 items. Your selection saves immediately. Use Clear filter to remove all selections.",
    [config.empty + " is the current default when this filter is empty."], [
      { customId: PREFIX + "filter-clear|" + rule.id + "|" + field, label: "Clear filter", style: ButtonStyle.Danger },
      { customId: PREFIX + "filter-list|" + rule.id, label: "All filters", style: ButtonStyle.Secondary }
    ], [picker]);
}
function milestonesPanel(entries) {
  const options = entries.slice(0, 25).map((entry) => ({
    label: entry.threshold.toLocaleString("en-US") + " messages",
    description: entry.enabled ? "Enabled" : "Paused",
    value: String(entry.threshold)
  }));
  const configured = entries.length ? entries.map((entry) => (entry.enabled ? "🟢" : "⏸️") + " " + entry.threshold.toLocaleString("en-US") + " messages").join("\n") : "No milestones configured yet.";
  return panel("Message milestones", "Celebrate member activity at message-count milestones. Choose an existing milestone to edit, pause, preview, or delete it.", [
    "**Configured milestones**\n" + configured,
    "**Available range**\n5,000–100,000 messages · increments of 5,000"
  ], [{ customId: PREFIX + "milestone-add", label: "Add milestone", style: ButtonStyle.Success },
    { customId: PREFIX + "home", label: "Back", style: ButtonStyle.Secondary }],
    options.length ? [selectMenu(PREFIX + "milestone-action", "Choose a milestone", options)] : []);
}
function logsPanel(logs) {
  const body = logs.length ? logs.map((entry) =>
    "• <t:" + Math.floor(entry.createdAt.getTime() / 1000) + ":R> · " + entry.status +
    " · rule " + entry.ruleId + " · <@" + entry.userId + "> · <#" + entry.channelId + ">"
  ).join("\n") : "No autoresponder executions logged yet.";
  return panel("Recent activity", body, [], [{ customId: PREFIX + "home", label: "Back to overview", style: ButtonStyle.Secondary }]);
}
function previewPanel(rule) {
  const decoded = decodeAutoResponseContent(rule.responseContent);
  const preview = rule.responseType === "random" ? (rule.randomResponses?.[0] ?? decoded.content) : decoded.content;
  return panel("Response preview · " + rule.name, "This is a text preview. Placeholders are replaced when a real message triggers the rule.\n\n" +
    preview + (decoded.media ? "\n\n📎 Attached " + decoded.media.mimeType.split("/")[1].toUpperCase() + " media will be included." : "") +
    "\n\n-# Preview only · No message was sent.",
    [], [{ customId: PREFIX + "rule-action-back|" + rule.id, label: "Back to rule", style: ButtonStyle.Secondary }]);
}

function findModalComponent(components, customId) {
  for (const entry of components ?? []) {
    const component = entry.component ?? entry;
    if (component?.customId === customId || component?.custom_id === customId) return component;
    const nested = findModalComponent(component?.components ?? entry.components, customId);
    if (nested) return nested;
  }
  return null;
}
function modalValue(interaction, customId) {
  const component = findModalComponent(interaction.components, customId);
  if (!component || typeof component.value !== "string") throw new TypeError("The form is missing the " + customId + " field. Please try again.");
  return component.value;
}
export function uploadedAttachment(interaction) {
  const fields = interaction.fields;
  const uploads = fields?.getUploadedFiles?.("media");
  const fromHelper = uploads?.first?.() ?? uploads?.values?.().next?.().value ?? null;
  if (fromHelper) return fromHelper;

  // Keep compatibility with raw modal-submit payloads and discord.js versions
  // where the convenience resolver does not expose the uploaded file.
  const component = fields?.fields?.get?.("media") ??
    fields?.components?.flatMap?.((entry) => entry.components ?? [entry])
      .map((entry) => entry.component ?? entry)
      .find((entry) => entry?.customId === "media" || entry?.custom_id === "media");
  const attachmentId = component?.values?.[0];
  if (!attachmentId) return null;
  const resolved = fields?.resolved?.attachments ?? interaction.data?.resolved?.attachments;
  return resolved?.get?.(attachmentId) ?? resolved?.[attachmentId] ?? null;
}

export async function handleAutoresponderPanelButton(i, prisma) {
  if (!i.customId?.startsWith(PREFIX)) return false;
  if (!i.guildId || !canManage(i)) {
    await i.reply({ content: "You need **Manage Server** to manage autoresponder settings.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const action = i.customId.slice(PREFIX.length).split("|")[0];
  if (action === "add") {
    await i.editReply(ruleMatchPanel());
    return true;
  }
  if (action === "cancel" || action === "home") {
    await i.editReply(await buildAutoresponderPanel(prisma, i.guildId, i.guild.name));
    return true;
  }
  if (action === "advanced-edit") {
    const ruleId = i.customId.slice(PREFIX.length).split("|")[1];
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === ruleId);
    if (!rule) throw new Error("That rule no longer exists.");
    await i.showModal(advancedRuleModal(rule));
    return true;
  }
  if (action === "filter-open" || action === "filter-clear" || action === "filter-list") {
    const [, ruleId, field] = i.customId.slice(PREFIX.length).split("|");
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === ruleId);
    if (!rule) throw new Error("That rule no longer exists.");
    if (action === "filter-open") {
      if (!Object.hasOwn(FILTER_FIELDS, field)) throw new TypeError("That filter is not supported.");
      if (FILTER_FIELDS[field].kind === "channel") await i.showModal(channelFilterModal(rule, field));
      else await i.editReply(ruleFilterPickerPanel(rule, field));
    } else if (action === "filter-clear") {
      if (!Object.hasOwn(FILTER_FIELDS, field)) throw new TypeError("That filter is not supported.");
      await updateAutoResponseRule(prisma, i.guildId, ruleId, { [field]: [] });
      await i.editReply(ruleFiltersPanel({ ...rule, [field]: [] }));
    } else {
      await i.editReply(ruleFiltersPanel(rule));
    }
    return true;
  }
  if (action === "rule-action-back") {
    const ruleId = i.customId.slice(PREFIX.length).split("|")[1];
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === ruleId);
    if (!rule) throw new Error("That rule no longer exists.");
    await i.editReply(ruleActionsPanel(rule));
    return true;
  }
  if (action === "refresh") {
    await i.deferUpdate();
    await i.editReply(await buildAutoresponderPanel(prisma, i.guildId, i.guild.name));
    return true;
  }
  if (action === "manage") {
    await i.editReply(manageRulesPanel(await listAutoResponseRules(prisma, i.guildId, { force: true })));
    return true;
  }
  if (action === "milestones") {
    await i.editReply(milestonesPanel(await listAutoResponseMilestones(prisma, i.guildId)));
    return true;
  }
  if (action === "milestone-add") {
    await i.showModal(milestoneModal());
    return true;
  }
  if (action === "logs") {
    await i.editReply(logsPanel(await getAutoResponseLogs(prisma, i.guildId, 10)));
    return true;
  }
  return true;
}

export async function handleAutoresponderPanelSelect(i, prisma) {
  if (!i.customId?.startsWith(PREFIX)) return false;
  if (!i.guildId || !canManage(i)) {
    await i.reply({ content: "You need **Manage Server** to manage autoresponder settings.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const parts = i.customId.slice(PREFIX.length).split("|");
  const kind = parts[0];
  const selected = i.isUserSelectMenu?.() ? i.users?.first()?.id : i.values?.[0];
  if (kind === "rule-match") {
    const ruleId = parts[1] ?? "new";
    if (!MATCHES.includes(selected)) throw new TypeError("Choose a valid trigger type.");
    const current = ruleId === "new" ? null : (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((rule) => rule.id === ruleId);
    if (ruleId !== "new" && !current) throw new Error("That rule no longer exists.");
    await i.editReply(ruleResponsePanel(ruleId, selected, current?.responseType ?? "text"));
    return true;
  }
  if (kind === "rule-member-mode") {
    const ruleId = parts[1] ?? "new";
    const purpose = parts[2];
    const matchType = parts[3];
    const responseType = parts[4];
    if (purpose !== "trigger" || !MATCHES.includes(matchType) || !RESPONSES.includes(responseType)) {
      throw new TypeError("Choose a valid member target.");
    }
    if (selected === "select") {
      const picker = new ActionRowBuilder().addComponents(
        new UserSelectMenuBuilder().setCustomId(PREFIX + "rule-member-select|" + ruleId + "|" + purpose + "|" + matchType + "|" + responseType)
          .setPlaceholder("Select a server member").setMinValues(1).setMaxValues(1)
      );
      await i.editReply(panel("Select a member", "Choose the exact Discord member from this server.", [],
        [{ customId: PREFIX + "cancel", label: "Cancel", style: ButtonStyle.Secondary }], [picker]));
    } else if (selected === "id" || selected === "mention") {
      await i.showModal(memberTargetInputModal(ruleId, purpose, matchType, responseType, selected));
    } else {
      throw new TypeError("Choose Select member, User ID, or Mention.");
    }
    return true;
  }
  if (kind === "rule-member-select") {
    const ruleId = parts[1] ?? "new";
    const purpose = parts[2];
    const matchType = parts[3];
    const responseType = parts[4];
    const targetId = selected;
    if (!/^\d{17,20}$/.test(targetId ?? "")) throw new TypeError("Choose a valid server member.");
    if (purpose === "trigger") {
      await i.editReply(ruleResponsePanel(ruleId, matchType, responseType, targetId));
    } else {
      throw new TypeError("Choose a member for a trigger, not a response target.");
    }
    return true;
  }
  if (kind === "rule-response") {
    const ruleId = parts[1] ?? "new";
    const matchType = parts[2];
    const mentionTarget = parts[3] ?? "";
    if (!MATCHES.includes(matchType) || !RESPONSES.includes(selected)) throw new TypeError("Choose a valid trigger and response format.");
    if (matchType === "user_mention" && !/^\d{17,20}$/.test(mentionTarget)) throw new TypeError("Choose the member this rule should watch.");
    const current = ruleId === "new" ? null : (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((rule) => rule.id === ruleId);
    if (ruleId !== "new" && !current) throw new Error("That rule no longer exists.");
    await i.showModal(ruleModal(ruleId, matchType, selected, current, mentionTarget));
    return true;
  }
  if (kind === "rule-action") {
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === selected);
    if (!rule) throw new Error("That rule no longer exists.");
    await i.editReply(ruleActionsPanel(rule));
    return true;
  }
  if (kind === "rule-do") {
    const ruleId = parts[1];
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === ruleId);
    if (!rule) throw new Error("That rule no longer exists.");
    if (selected === "edit") {
      await i.editReply(ruleMatchPanel(rule.id, rule.matchType));
      return true;
    }
    if (selected === "advanced") {
      await i.editReply(advancedSettingsPanel(rule));
      return true;
    }
    if (selected === "filters") {
      await i.editReply(ruleFiltersPanel(rule));
      return true;
    }
    if (selected === "toggle") {
      await updateAutoResponseRule(prisma, i.guildId, ruleId, { enabled: !rule.enabled });
      await i.editReply(ruleActionsPanel({ ...rule, enabled: !rule.enabled }));
    } else if (selected === "remove") {
      const media = decodeAutoResponseContent(rule.responseContent).media;
      await deleteAutoResponseRule(prisma, i.guildId, ruleId);
      await deleteAutoResponseMedia(media);
      await i.editReply(await buildAutoresponderPanel(prisma, i.guildId, i.guild.name));
    } else if (selected === "remove-media") {
      const decoded = decodeAutoResponseContent(rule.responseContent);
      await updateAutoResponseRule(prisma, i.guildId, ruleId, { responseContent: decoded.content });
      await deleteAutoResponseMedia(decoded.media);
      await i.editReply(ruleActionsPanel({ ...rule, responseContent: decoded.content }));
    } else {
      await i.editReply(previewPanel(rule));
    }
    return true;
  }
  if (kind === "rule-action-back") {
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === parts[1]);
    if (!rule) throw new Error("That rule no longer exists.");
    await i.editReply(ruleActionsPanel(rule));
    return true;
  }
  if (kind === "advanced-toggle") {
    const ruleId = parts[1];
    const field = parts[2];
    if (!["caseSensitive", "stopOnMatch"].includes(field) || !["true", "false"].includes(selected)) {
      throw new TypeError("Choose a valid advanced setting.");
    }
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === ruleId);
    if (!rule) throw new Error("That rule no longer exists.");
    const value = selected === "true";
    await updateAutoResponseRule(prisma, i.guildId, ruleId, { [field]: value });
    await i.editReply(advancedSettingsPanel({ ...rule, [field]: value }));
    return true;
  }
  if (kind === "filter") {
    const ruleId = parts[1];
    const field = parts[2];
    const allowed = ["allowedChannelIds", "ignoredChannelIds", "allowedRoleIds", "ignoredRoleIds"];
    if (!allowed.includes(field)) throw new TypeError("That filter is not supported.");
    const values = [...new Set((i.values ?? []).map(String))];
    if (values.length > 25 || values.some((value) => !/^\d{17,20}$/.test(value))) throw new TypeError("Select up to 25 valid channels or roles.");
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === ruleId);
    if (!rule) throw new Error("That rule no longer exists.");
    await updateAutoResponseRule(prisma, i.guildId, ruleId, { [field]: values });
    await i.editReply(ruleFiltersPanel({ ...rule, [field]: values }));
    return true;
  }
  if (kind === "milestone-action") {
    const threshold = Number(selected);
    const entry = (await listAutoResponseMilestones(prisma, i.guildId)).find((item) => item.threshold === threshold);
    if (!entry) throw new Error("That milestone no longer exists.");
    const menu = selectMenu(PREFIX + "milestone-do|" + threshold, "Choose an action", [
      { label: "Edit announcement", value: "edit" },
      { label: entry.enabled ? "Pause milestone" : "Enable milestone", value: "toggle" },
      { label: "Delete milestone", value: "remove" },
      { label: "Preview announcement", value: "test" }
    ]);
    await i.editReply(panel("Milestone settings", "**" + threshold.toLocaleString("en-US") + " messages**\n" +
      (entry.enabled ? "🟢 Enabled" : "⏸️ Paused") + "\n\nChoose what you want to do.", [
      entry.responseContent
    ], [{ customId: PREFIX + "milestones", label: "Back to milestones", style: ButtonStyle.Secondary }], [menu]));
    return true;
  }
  if (kind === "milestone-do") {
    const threshold = Number(parts[1]);
    const entry = (await listAutoResponseMilestones(prisma, i.guildId)).find((item) => item.threshold === threshold);
    if (!entry) throw new Error("That milestone no longer exists.");
    if (selected === "edit") {
      await i.showModal(milestoneModal(entry));
      return true;
    }
    if (selected === "toggle") {
      await toggleAutoResponseMilestone(prisma, i.guildId, threshold, !entry.enabled);
      await i.editReply(milestonesPanel(await listAutoResponseMilestones(prisma, i.guildId)));
    } else if (selected === "remove") {
      await removeAutoResponseMilestone(prisma, i.guildId, threshold);
      await i.editReply(milestonesPanel(await listAutoResponseMilestones(prisma, i.guildId)));
    } else {
      await i.editReply(panel("Milestone preview", entry.responseContent + "\n\n-# Preview only · No message was sent.", [],
        [{ customId: PREFIX + "milestones", label: "Back to milestones", style: ButtonStyle.Secondary }]));
    }
    return true;
  }
  return true;
}

export async function handleAutoresponderPanelModal(i, prisma) {
  if (!i.customId?.startsWith(PREFIX)) return false;
  if (!i.guildId || !canManage(i)) {
    await i.reply({ content: "You need **Manage Server** to save autoresponder settings.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const parts = i.customId.slice(PREFIX.length).split("|");
  const action = parts[0];
  if (action === "filter-channel-save") {
    const ruleId = parts[1];
    const field = parts[2];
    if (!["allowedChannelIds", "ignoredChannelIds"].includes(field)) throw new TypeError("That channel filter is not supported.");
    const raw = modalValue(i, "channel_ids").trim();
    const values = [...new Set(raw.split(/[\s,]+/).filter(Boolean))];
    if (values.length > 25 || values.some((value) => !/^\d{17,20}$/.test(value))) {
      throw new TypeError("Enter up to 25 valid Discord channel IDs (17–20 digits), separated by commas or new lines.");
    }
    const rule = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((entry) => entry.id === ruleId);
    if (!rule) throw new Error("That rule no longer exists.");
    await updateAutoResponseRule(prisma, i.guildId, ruleId, { [field]: values });
    await i.reply({ ...ruleFiltersPanel({ ...rule, [field]: values }), flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    return true;
  }
  if (action === "member-target-save") {
    const ruleId = parts[1] ?? "new";
    const purpose = parts[2];
    const matchType = parts[3];
    const responseType = parts[4];
    const targetId = normalizeMemberTarget(modalValue(i, "member_target"));
    if (!targetId) throw new TypeError("Enter a valid Discord user ID or mention, such as 123456789012345678 or <@123456789012345678>.");
    if (purpose !== "trigger" || !["user_mention", "user_message"].includes(matchType) || !RESPONSES.includes(responseType)) {
      throw new TypeError("This member target is not valid for the selected trigger.");
    }
    await i.reply({ content: "Member target saved. Continue choosing the response format.", flags: MessageFlags.Ephemeral });
    await i.followUp({ ...ruleResponsePanel(ruleId, matchType, responseType, targetId), flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    return true;
  }
  if (action === "rule-save") {
    const ruleId = parts[1];
    const matchType = parts[2];
    const responseType = parts[3];
    if (!MATCHES.includes(matchType) || !RESPONSES.includes(responseType)) throw new TypeError("The selected trigger or response format is no longer valid.");
    const data = {
      name: modalValue(i, "name").trim(),
      trigger: ["user_mention", "user_message"].includes(matchType) ? (parts[4] ?? "") : modalValue(i, "trigger").trim(),
      responseContent: (findModalComponent(i.components, "response")?.value ?? "").trim(),
      matchType, responseType,
      cooldownSeconds: 2, perUserCooldownSeconds: 5, priority: 0, deleteAfterSeconds: 0,
      caseSensitive: false, stopOnMatch: true, allowedChannelIds: [], ignoredChannelIds: [], allowedRoleIds: [], ignoredRoleIds: []
    };
    const current = ruleId === "new" ? null : (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((rule) => rule.id === ruleId);
    if (ruleId !== "new" && !current) throw new Error("That rule no longer exists.");
    if (!current && (await listAutoResponseRules(prisma, i.guildId, { force: true })).length >= 50) {
      throw new RangeError("This server has reached the 50-rule limit.");
    }
    let newMedia = null;
    try {
      const upload = uploadedAttachment(i);
      if (upload) newMedia = await saveAutoResponseUpload(upload);
      const oldMedia = current ? decodeAutoResponseContent(current.responseContent).media : null;
      const media = newMedia ?? oldMedia;
      const valid = validatePanelRule({ ...data, mediaAttached: Boolean(media) });
      const responseContent = encodeAutoResponseContent(valid.responseContent, media);
      const randomResponses = responseType === "random"
        ? valid.responseContent.split(/\s*\|\|\s*/).filter(Boolean).slice(0, 10)
        : [];
      if (current) {
        await updateAutoResponseRule(prisma, i.guildId, ruleId, {
          ...valid, responseContent, randomResponses,
          cooldownSeconds: current.cooldownSeconds,
          perUserCooldownSeconds: current.perUserCooldownSeconds,
          priority: current.priority,
          deleteAfterSeconds: current.deleteAfterSeconds,
          caseSensitive: current.caseSensitive,
          stopOnMatch: current.stopOnMatch,
          allowedChannelIds: current.allowedChannelIds,
          ignoredChannelIds: current.ignoredChannelIds,
          allowedRoleIds: current.allowedRoleIds,
          ignoredRoleIds: current.ignoredRoleIds
        });
        if (newMedia && oldMedia) await deleteAutoResponseMedia(oldMedia).catch(() => {});
      } else {
        await createAutoResponseRule(prisma, i.guildId, { ...valid, responseContent, randomResponses });
      }
      await i.reply({
        content: (current ? "Updated " : "Created ") + "**" + valid.name + "**. " +
          (media ? "Your media file is saved with the rule." : "The rule is ready to use."),
        flags: MessageFlags.Ephemeral
      });
    } catch (error) {
      if (newMedia) await deleteAutoResponseMedia(newMedia).catch(() => {});
      throw error;
    }
    return true;
  }
  if (action === "advanced-save") {
    const id = parts[1];
    const current = (await listAutoResponseRules(prisma, i.guildId, { force: true })).find((rule) => rule.id === id);
    if (!current) throw new Error("That rule no longer exists.");
    const number = (field, min, max) => {
      const raw = i.fields.getTextInputValue(field).trim();
      const value = Number(raw);
      if (!/^\d+$/.test(raw) && !(field === "priority" && /^-?\d+$/.test(raw))) throw new RangeError(field + " must be a whole number.");
      if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(field + " is outside its allowed range.");
      return value;
    };
    await updateAutoResponseRule(prisma, i.guildId, id, {
      cooldownSeconds: number("cooldown", 0, 86400),
      perUserCooldownSeconds: number("user_cooldown", 0, 86400),
      priority: number("priority", -100, 100),
      deleteAfterSeconds: number("delete_after", 0, 86400)
    });
    await i.reply({ content: "Saved advanced settings for **" + current.name + "**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "milestone-save") {
    const threshold = parseMessageMilestoneThreshold(i.fields.getTextInputValue("threshold"));
    const response = i.fields.getTextInputValue("response").trim();
    if (!response || response.length > 1800) throw new RangeError("Enter an announcement between 1 and 1,800 characters.");
    await upsertAutoResponseMilestone(prisma, i.guildId, threshold, response);
    await i.reply({ content: "Saved the **" + threshold.toLocaleString("en-US") + "-message** celebration. It is enabled.", flags: MessageFlags.Ephemeral });
    return true;
  }
  return false;
}
