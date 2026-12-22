import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ModalBuilder,
  PermissionFlagsBits, RoleSelectMenuBuilder, UserSelectMenuBuilder, ChannelSelectMenuBuilder, ChannelType, StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder, TextInputBuilder, TextInputStyle
} from "discord.js";
import { THEME } from "../../../averoui/theme.js";
import { getServerEmoji, getFlaticonEmoji } from "../../../averoui/server-emojis.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import { getGuildSettings, updateGuildSettings, GUILD_PROFILE_THEMES } from "../../db/guild-settings-repository.js";
import {
  getAutoReactionSettings, updateAutoReactionSettings, getAutoReactionRolePerks,
  upsertAutoReactionRolePerk, removeAutoReactionRolePerk, upsertAutoReactionUserPerk, removeAutoReactionUserPerk
} from "../../db/auto-reaction-repository.js";
import { normalizeReactionEmoji, resolveSharedCustomEmoji } from "../auto-reactions.js";
import { SHOP_ITEMS } from "../shop-catalog.js";
import { handleCommandPermissionsButton, handleCommandPermissionsSelect } from "../command-permissions.js";
import { listCreatorRewardMilestones, saveCreatorRewardMilestone, revokeCreatorMilestone } from "../../db/creator-complete-repository.js";
import { processCreatorMilestoneRewards } from "../creator-rewards.js";

const SUPPORT_URL = "https://discord.com/channels/1434292419788017766/1434554043581337601";
const ROLE_ID_PATTERN = /^\d{17,20}$/;
const THEME_LABELS = Object.freeze({ violet: "Violet", ocean: "Ocean", sunset: "Sunset", mint: "Mint", mono: "Mono" });
const UNICODE_REACTION_CHOICES = Object.freeze([
  ["🎉", "Party popper"], ["❤️", "Red heart"], ["🔥", "Fire"], ["⭐", "Star"],
  ["💎", "Gem"], ["✨", "Sparkles"], ["😂", "Laughing"], ["👀", "Eyes"],
  ["🚀", "Rocket"], ["💜", "Purple heart"], ["👍", "Thumbs up"], ["🏆", "Trophy"],
  ["🎮", "Game controller"], ["🌟", "Glowing star"], ["🥳", "Party face"],
  ["💯", "Hundred points"], ["🫡", "Saluting face"], ["🤝", "Handshake"]
]);
function channelSelectRow(customId, placeholder) {
  return new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder(placeholder)
    .setMinValues(1)
    .setMaxValues(25)
    .setChannelTypes([
      ChannelType.GuildText,
      ChannelType.GuildAnnouncement,
      ChannelType.PublicThread,
      ChannelType.PrivateThread,
      ChannelType.AnnouncementThread,
      ChannelType.GuildForum
    ]));
}

function liveBoardChannelSelectRow(customId, placeholder) {
  return new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder(placeholder)
    .setMinValues(1)
    .setMaxValues(1)
    .setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement]));
}
function userSelectRow(customId, placeholder) {
  return new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1));
}
function selectedConfigUserId(interaction) {
  return interaction.users?.first()?.id ?? interaction.values?.[0] ?? null;
}

function roleSelectRow(customId, placeholder) {
  return new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1)
  );
}
function reactionEmojiModal(roleId) {
  const input = new TextInputBuilder()
    .setCustomId("reactionEmoji")
    .setLabel("Paste one emoji")
    .setPlaceholder("🔥 or <:name:id> or <a:name:id>")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(100);
  return new ModalBuilder()
    .setCustomId("avero-config-modal|reaction-emoji|" + roleId)
    .setTitle("Paste reaction emoji")
    .addComponents(new ActionRowBuilder().addComponents(input));
}
function emojiPickerRows(guild, roleId, customEmojis) {
  const unicodeMenu = new StringSelectMenuBuilder()
    .setCustomId("avero-config-select|reaction-unicode|" + roleId)
    .setPlaceholder("Choose a Unicode emoji")
    .addOptions(UNICODE_REACTION_CHOICES.map(([emoji, label]) =>
      new StringSelectMenuOptionBuilder().setLabel(label).setValue(emoji).setEmoji(emoji)
    ));
  const rows = [new ActionRowBuilder().addComponents(unicodeMenu)];
  if (customEmojis.length) {
    const customMenu = new StringSelectMenuBuilder()
      .setCustomId("avero-config-select|reaction-custom|" + roleId)
      .setPlaceholder("Choose a custom server emoji")
      .addOptions(customEmojis.slice(0, 25).map((emoji) =>
        new StringSelectMenuOptionBuilder()
          .setLabel((emoji.name || "server-emoji").slice(0, 100))
          .setValue(emoji.id)
          .setEmoji({ id: emoji.id, name: emoji.name || undefined, animated: emoji.animated })
      ));
    rows.push(new ActionRowBuilder().addComponents(customMenu));
  }
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("avero-config-select|reaction-paste|" + roleId)
      .setLabel("Paste any emoji")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("avero-config-select|reaction-cancel").setLabel("Cancel").setStyle(ButtonStyle.Secondary)
  ));
  return rows;
}
async function showReactionUserPicker(interaction, mode) {
  await interaction.reply({ content: mode === "remove" ? "Select the member whose reaction perk you want to remove." : "Select the member who should receive a personal reaction perk.", components: [userSelectRow("avero-config-select|reaction-user|" + mode, "Choose a server member")], flags: MessageFlags.Ephemeral });
}
async function showReactionRolePicker(interaction, mode) {
  const isRemove = mode === "remove";
  await interaction.reply({
    content: isRemove
      ? "Select the server role whose reaction perk you want to remove."
      : "Select the server role that should receive a reaction perk. You can edit an existing role too.",
    components: [roleSelectRow("avero-config-select|reaction-role|" + mode, "Choose a server role")],
    flags: MessageFlags.Ephemeral
  });
}

function isAdministrator(interaction) {
  const permissions = interaction.memberPermissions ?? interaction.member?.permissions;
  return Boolean(
    permissions?.has(PermissionFlagsBits.Administrator) ||
    interaction.guild?.ownerId === interaction.user?.id
  );
}
async function canManage(interaction, prisma) {
  if (isAdministrator(interaction)) return true;
  if (!interaction.guildId || !prisma) return false;
  const settings = await getGuildSettings(prisma, interaction.guildId);
  const roleIds = interaction.member?.roles?.cache?.keys
    ? [...interaction.member.roles.cache.keys()]
    : [];
  return Array.isArray(settings.commandRolePermissions) &&
    settings.commandRolePermissions.some((entry) =>
      roleIds.includes(entry.roleId) &&
      Array.isArray(entry.commands) &&
      entry.commands.includes("config")
    );
}
function textInput(id, label, value, { style = TextInputStyle.Short, required = false, maxLength = 1000 } = {}) {
  const input = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(maxLength);
  if (value !== undefined && value !== null && String(value).length) input.setValue(String(value).slice(0, maxLength));
  return new ActionRowBuilder().addComponents(input);
}
function configModal(kind, settings) {
  const modal = new ModalBuilder().setCustomId("avero-config-modal|" + kind)
    .setTitle(kind === "games" ? "Games & Currency" : kind === "roles" ? "Role perks" :
      kind === "reaction-add" ? "Add reaction perk" : kind === "reaction-remove" ? "Remove reaction perk" : "Avero server profile");
  if (kind === "games") {
    modal.addComponents(
      textInput("dailyReward", "Daily coins (1–100000)", settings.dailyReward, { required: true }),
      textInput("workMinReward", "Work minimum (1–100000)", settings.workMinReward, { required: true }),
      textInput("workMaxReward", "Work maximum (1–100000)", settings.workMaxReward, { required: true })
    );
  } else if (kind === "roles") {
    modal.addComponents(
      textInput("boosterRoleId", "Booster role ID (blank = off)", settings.boosterRoleId),
      textInput("funderRoleId", "Funder role ID (blank = off)", settings.funderRoleId),
      textInput("voterRoleId", "Voter role ID (blank = off)", settings.voterRoleId)
    );
  } else if (kind === "role-bonus") {
    modal.addComponents(
      textInput("bonusCoins", "Daily bonus coins (0–100000)", "0", { required: true }),
      textInput("bonusGems", "Daily bonus gems (0–100000)", "0", { required: true })
    );
  } else if (kind === "reaction-add") {
    modal.addComponents(
      textInput("reactionRoleId", "Discord role ID", "", { required: true, maxLength: 20 }),
      textInput("reactionEmoji", "One emoji (Unicode or server custom)", "", { required: true, maxLength: 100 })
    );
  } else if (kind === "reaction-remove") {
    modal.addComponents(
      textInput("reactionRoleId", "Discord role ID to remove", "", { required: true, maxLength: 20 })
    );
  } else {
    modal.addComponents(
      textInput("profileName", "Avero display name (max 32)", settings.profileName, { maxLength: 32 }),
      textInput("profileBio", "Server profile bio (max 190)", settings.profileBio, { style: TextInputStyle.Paragraph, maxLength: 190 })
    );
  }
  return modal;
}
async function buildReactionPerksPanel(prisma, guildId, guildName) {
  const [settings, perks] = await Promise.all([
    getAutoReactionSettings(prisma, guildId),
    getAutoReactionRolePerks(prisma, guildId)
  ]);
  const perkLines = perks.length
    ? perks.map((perk) => (perk.roleId ? "<@&" + perk.roleId + ">" : "<@" + perk.userId + ">") + " · " + perk.emoji).join("\n")
    : "No reaction perks configured yet.";
  const buttons = [
    { customId: "avero-config|reaction-add", label: "Add / edit role", style: ButtonStyle.Primary },
    { customId: "avero-config|reaction-remove", label: "Remove role", style: ButtonStyle.Secondary },
    { customId: "avero-config|reaction-add-user", label: "Add / edit user", style: ButtonStyle.Primary },
    { customId: "avero-config|reaction-remove-user", label: "Remove user", style: ButtonStyle.Secondary },
    { customId: "avero-config|reaction-ignore", label: "Ignore channels", style: ButtonStyle.Secondary },
    { customId: "avero-config|reaction-allow", label: "Allow channels", style: ButtonStyle.Secondary },
    { customId: "avero-config|reaction-toggle", label: settings.enabled ? "Pause perks" : "Enable perks", style: settings.enabled ? ButtonStyle.Secondary : ButtonStyle.Success },
    { customId: "avero-config|reaction-back", label: "Back to config", style: ButtonStyle.Secondary }
  ];
  return gamePayload(createGamePanel({
    title: getFlaticonEmoji("shield-check", getServerEmoji("staff", "🛡️")) + " Reaction Perks",
    eyebrow: "AVERO • CONFIG",
    description: "Settings for **" + guildName + "**. Avero reacts when a configured role member or individually selected member mentions someone.",
    color: THEME.colors.primary,
    sections: [
      "**STATUS** · " + (settings.enabled ? getFlaticonEmoji("shield-check", getServerEmoji("success", "✓")) + " Enabled" : getFlaticonEmoji("warning", getServerEmoji("staff-alert", "⚠️")) + " Paused"),
      "**" + getFlaticonEmoji("shield", getServerEmoji("moderator", "🛡️")) + " ROLE & USER REACTIONS**\n" + perkLines,
      "**IGNORED CHANNELS**\n" + (settings.ignoredChannelIds.length ? settings.ignoredChannelIds.map((id) => "<#" + id + ">").join(", ") : "All text channels are eligible."),
      "**HOW IT WORKS**\nOnly messages that mention another user trigger reactions. Each matching role and individually selected member can have a different emoji. Duplicate emojis are added only once. You can pause the feature or exclude specific channels."
    ],
    buttons,
    footer: "ADMIN OR ASSIGNED /CONFIG STAFF • SERVER-SCOPED",
    separators: true
  }));
}
async function buildRoleBonusesPanel(prisma, guildId, guildName) {
  const settings = await getGuildSettings(prisma, guildId);
  const rules = Array.isArray(settings.roleBonusRules) ? settings.roleBonusRules : [];
  const sections = rules.length
    ? rules.map((rule) => {
      const target = rule.roleId ? "<@&" + rule.roleId + ">" : "<@" + rule.userId + ">";
      const rewards = rule.coins || rule.gems
        ? "**" + rule.coins.toLocaleString("en-US") + " coins** + **" + rule.gems.toLocaleString("en-US") + " gems** per daily claim"
        : "No daily currency bonus";
      const votes = rule.voteLimit ? " · **" + rule.voteLimit + " reputation votes/day**" : "";
      return target + " · " + rewards + votes + ".";
    })
    : ["No custom role or user rules configured yet. The default reputation allowance is 3 votes per day."];
  return gamePayload(createGamePanel({
    title: "Role rewards & vote limits",
    eyebrow: "AVERO / CONFIG / REWARDS",
    description: "Set daily coin/gem bonuses and higher reputation vote allowances for specific roles or individual members. Everyone starts with 3 reputation votes per UTC day; matching role limits use the highest configured value, while an individual user rule takes priority.",
    sections,
    buttons: [
      { customId: "avero-config|bonus-add", label: "Add / edit role", style: ButtonStyle.Primary },
      { customId: "avero-config|bonus-remove", label: "Remove role", style: ButtonStyle.Secondary },
      { customId: "avero-config|bonus-user-add", label: "Set user vote limit", style: ButtonStyle.Primary },
      { customId: "avero-config|bonus-user-remove", label: "Remove user limit", style: ButtonStyle.Secondary },
      { customId: "avero-config|bonus-back", label: "Back to settings", style: ButtonStyle.Secondary }
    ],
    footer: "3 VOTES/DAY DEFAULT • ROLE OR USER OVERRIDES UP TO 50 • SERVER-SCOPED",
    separators: true
  }));
}


function liveRewardRule(rules, periodType, metric, position) {
  return rules.find((rule) => rule.periodType === periodType && rule.metric === metric && rule.position === position) ?? {};
}
function liveRewardLabel(rule) {
  const parts = [];
  if (rule.roleId) parts.push("<@&" + rule.roleId + ">");
  if (rule.coins) parts.push(rule.coins.toLocaleString("en-US") + " coins");
  if (rule.gems) parts.push(rule.gems.toLocaleString("en-US") + " gems");
  if (rule.itemId) parts.push(SHOP_ITEMS.find((item) => item.id === rule.itemId)?.name ?? rule.itemId);
  return parts.length ? parts.join(" · ") : "No reward configured";
}
async function getLiveBoardSetting(prisma, guildId) {
  return prisma.activityBoardSetting.upsert({ where: { guildId }, create: { guildId }, update: {} });
}
function liveRewardBoardPicker() {
  const menu = new StringSelectMenuBuilder().setCustomId("avero-config-select|live-reward-board")
    .setPlaceholder("Choose one of the two live boards").addOptions(
      { label: "Daily Activity Leaderboard", value: "daily", description: "Combined daily voice + chat board" },
      { label: "Weekly Activity Leaderboard", value: "weekly", description: "Combined weekly voice + chat board" }
    );
  return gamePayload(createGamePanel({
    title: "Placement reward editor", eyebrow: "AVERO / CONFIG / LIVE BOARDS / REWARDS",
    description: "Choose one of the two live boards. Each board contains both voice and chat rankings.",
    sections: ["**DAILY ACTIVITY** · One board with Voice + Chat. Resets every 24 hours.", "**WEEKLY ACTIVITY** · One board with Voice + Chat. Resets every 7 days.", "**REWARD TYPES** · Configure role, coins, gems and a shop item independently for each metric and place (1–10)."],
    selectMenus: [new ActionRowBuilder().addComponents(menu)],
    buttons: [{ customId: "avero-config|live-reward-boards", label: "Back to live boards" }],
    footer: "TWO LIVE BOARDS TOTAL • CHANGES APPLY TO FUTURE COMPLETED PERIODS", separators: true
  }));
}
function liveRewardMetricPicker(periodType) {
  const periodLabel = periodType === "daily" ? "Daily" : "Weekly";
  const menu = new StringSelectMenuBuilder().setCustomId("avero-config-select|live-reward-metric|" + periodType)
    .setPlaceholder("Choose a section inside this board").addOptions(
      { label: "Voice activity", value: "voice", description: periodLabel + " voice-time Top 10 rewards" },
      { label: "Chat activity", value: "chat", description: periodLabel + " chat Top 10 rewards" }
    );
  return gamePayload(createGamePanel({
    title: periodLabel + " Activity Leaderboard", eyebrow: "AVERO / CONFIG / PLACEMENT REWARDS",
    description: "This is one combined " + periodLabel.toLowerCase() + " board. Choose which section's placements you want to configure.",
    sections: ["**VOICE ACTIVITY** · Top 10 voice-time rankings.", "**CHAT ACTIVITY** · Top 10 message rankings.", "Each section has its own rewards for places 1–10."],
    selectMenus: [new ActionRowBuilder().addComponents(menu)],
    buttons: [{ customId: "avero-config|live-reward-boards", label: "Choose other board" }],
    footer: "TWO LIVE BOARDS TOTAL • VOICE + CHAT IN EACH", separators: true
  }));
}
async function liveRewardPositionPanel(prisma, guildId, periodType, metric, position = 1) {
  const setting = await getLiveBoardSetting(prisma, guildId);
  const rules = Array.isArray(setting.rewardRules) ? setting.rewardRules : [];
  const rule = liveRewardRule(rules, periodType, metric, position);
  const periodLabel = periodType === "daily" ? "Daily" : "Weekly";
  const metricLabel = metric === "voice" ? "Voice activity" : "Chat activity";
  const menu = new StringSelectMenuBuilder()
    .setCustomId("avero-config-select|live-reward-position|" + periodType + "|" + metric)
    .setPlaceholder("Choose a placement (1–10)")
    .addOptions(Array.from({ length: 10 }, (_, index) => ({
      label: "Place #" + (index + 1), value: String(index + 1),
      description: liveRewardLabel(liveRewardRule(rules, periodType, metric, index + 1)).slice(0, 100),
      default: index + 1 === position
    })));
  return gamePayload(createGamePanel({
    title: periodLabel + " " + metricLabel + " rewards",
    eyebrow: "AVERO / CONFIG / PLACEMENT REWARDS",
    description: "Configure **" + periodLabel.toLowerCase() + " " + metricLabel.toLowerCase() + " · Place #" + position + "**. Each place is independent; combine a role, currency and an item.",
    sections: ["**CURRENT REWARD**\n" + liveRewardLabel(rule), "**AVAILABLE REWARDS**\nRole · Coins · Gems · Shop item", "**HOW IT WORKS**\nAvero grants this reward to the member who finishes in this position when the period closes. Each placement is paid once."],
    selectMenus: [new ActionRowBuilder().addComponents(menu)],
    buttons: [
      { customId: "avero-config|live-reward-role|" + periodType + "|" + metric + "|" + position, label: rule.roleId ? "Change role" : "Add role", style: ButtonStyle.Primary },
      { customId: "avero-config|live-reward-currency|" + periodType + "|" + metric + "|" + position, label: "Set coins & gems" },
      { customId: "avero-config|live-reward-item|" + periodType + "|" + metric + "|" + position, label: rule.itemId ? "Change item" : "Add shop item" },
      { customId: "avero-config|live-reward-clear|" + periodType + "|" + metric + "|" + position, label: "Clear this place", style: ButtonStyle.Danger, disabled: !rule.roleId && !rule.coins && !rule.gems && !rule.itemId },
      { customId: "avero-config|live-reward-boards", label: "Choose another leaderboard" }
    ],
    footer: "ONLY THIS PLACEMENT IS EDITED • NO JSON OR ROLE IDS REQUIRED", separators: true
  }));
}
async function liveRewardRolePicker(prisma, guildId, periodType, metric, position) {
  const setting = await getLiveBoardSetting(prisma, guildId);
  const rule = liveRewardRule(Array.isArray(setting.rewardRules) ? setting.rewardRules : [], periodType, metric, position);
  const picker = new RoleSelectMenuBuilder().setCustomId("avero-config-select|live-reward-role|" + periodType + "|" + metric + "|" + position)
    .setPlaceholder("Choose the role to grant").setMinValues(1).setMaxValues(1);
  return gamePayload(createGamePanel({
    title: "Role reward · Place #" + position, eyebrow: "AVERO / CONFIG / PLACEMENT REWARDS",
    description: "Choose a regular server role. Avero grants it to the winner of this placement when the period closes.",
    sections: [rule.roleId ? "**CURRENT ROLE** · <@&" + rule.roleId + ">" : "No role is assigned to this placement."],
    selectMenus: [new ActionRowBuilder().addComponents(picker)],
    buttons: [{ customId: "avero-config|live-reward-position|" + periodType + "|" + metric + "|" + position, label: "Back to placement" }],
    footer: "AVERO NEEDS MANAGE ROLES AND A HIGHER ROLE POSITION", separators: true
  }));
}
async function liveRewardItemPicker(prisma, guildId, periodType, metric, position) {
  const setting = await getLiveBoardSetting(prisma, guildId);
  const rule = liveRewardRule(Array.isArray(setting.rewardRules) ? setting.rewardRules : [], periodType, metric, position);
  const items = SHOP_ITEMS.filter((item) => !item.hidden && item.category !== "legacy_badges").slice(0, 25);
  const menu = new StringSelectMenuBuilder().setCustomId("avero-config-select|live-reward-item|" + periodType + "|" + metric + "|" + position)
    .setPlaceholder("Choose a shop item").addOptions(items.map((item) => ({
      label: item.name.slice(0, 100), value: item.id,
      description: (item.rarity + " · " + item.currency + " shop item").slice(0, 100),
      default: item.id === rule.itemId
    })));
  return gamePayload(createGamePanel({
    title: "Item reward · Place #" + position, eyebrow: "AVERO / CONFIG / PLACEMENT REWARDS",
    description: "Choose an item from Avero's visible shop catalogue. Winners receive it directly in their collection without paying.",
    sections: [rule.itemId ? "**CURRENT ITEM** · " + (SHOP_ITEMS.find((item) => item.id === rule.itemId)?.name ?? rule.itemId) : "No item is assigned to this placement."],
    selectMenus: [new ActionRowBuilder().addComponents(menu)],
    buttons: [{ customId: "avero-config|live-reward-position|" + periodType + "|" + metric + "|" + position, label: "Back to placement" }],
    footer: "SHOP ITEM AWARDED ONCE PER COMPLETED PERIOD", separators: true
  }));
}
async function buildLiveLeaderboardPanel(prisma, guildId) {
  const setting = await getLiveBoardSetting(prisma, guildId);
  const labels = [["daily", "Daily activity"], ["weekly", "Weekly activity"]];
  const sections = labels.map(([key, label]) => {
    const channelId = setting[key + "ChannelId"];
    return "**" + label + "** · " + (channelId ? "<#" + channelId + ">" : "Not configured");
  });
  const rules = Array.isArray(setting.rewardRules) ? setting.rewardRules : [];
  const configured = rules.filter((rule) => rule.enabled !== false && (rule.roleId || rule.coins || rule.gems || rule.itemId)).length;
  return gamePayload(createGamePanel({
    title: "Live activity leaderboards", eyebrow: "AVERO / CONFIG / LIVE BOARDS",
    description: "Two combined live boards: daily voice + chat and weekly voice + chat. Daily periods roll every 24 hours; weekly periods roll every 7 days. Each configured board is edited in place every 5 minutes.",
    sections: [...sections, "**PLACEMENT REWARDS**\n" + configured + " of 40 placements have rewards configured. Assign roles, coins, gems and shop items independently to each place."],
    buttons: [
      { customId: "avero-config|live-channel|daily", label: "Daily board channel" },
      { customId: "avero-config|live-channel|weekly", label: "Weekly board channel" },
      { customId: "avero-config|live-rewards", label: "Open reward editor", style: ButtonStyle.Primary },
      { customId: "avero-config|live-back", label: "Back to settings", style: ButtonStyle.Secondary }
    ],
    footer: "SERVER-SCOPED • NON-PINGING NAMES • 5-MINUTE REFRESH", separators: true
  }));
}


async function creatorBoostStaffOverview(prisma, guildId) {
  const [approved, pending, videos, invites, connections, milestones] = await Promise.all([
    prisma.creatorApplication.count({ where: { guildId, status: "approved" } }),
    prisma.creatorApplication.count({ where: { guildId, status: "pending" } }),
    prisma.creatorVideo.count({ where: { guildId } }),
    prisma.creatorInviteAttribution.count({ where: { guildId } }),
    prisma.creatorPlatformConnection.count({ where: { guildId, enabled: true } }),
    prisma.creatorRewardMilestone.count({ where: { guildId, enabled: true } })
  ]);
  return gamePayload(createGamePanel({
    title: "Creator Boost · staff overview", eyebrow: "AVERO / CONFIG / CREATOR BOOST",
    sections: [
      "**CREATORS** · " + approved + " approved · " + pending + " pending",
      "**ACTIVITY** · " + videos + " videos · " + invites + " attributed invites",
      "**AUTOMATION** · " + connections + " connected accounts · " + milestones + " active milestones"
    ],
    buttons: [{ customId: "avero-config|creator-boost", label: "Back to Creator Boost" }],
    footer: "STAFF ONLY · SERVER-SCOPED", separators: true
  }));
}
async function creatorBoostMilestonesPanel(prisma, guildId) {
  const milestones = await listCreatorRewardMilestones(prisma, guildId);
  const sections = milestones.length ? milestones.map((m) =>
    "**" + m.name + "** · `" + m.key + "` · " + m.threshold + " " + m.metric + " · " +
    (m.enabled ? "Enabled" : "Paused") + (m.roleId ? " · <@&" + m.roleId + ">" : "") +
    (m.coins ? " · " + m.coins + " coins" : "")
  ) : ["No milestones configured yet."];
  const options = milestones.slice(0, 25).map((m) => ({
    label: m.name.slice(0, 100), value: m.key,
    description: (m.threshold + " " + m.metric + " · " + (m.enabled ? "Enabled" : "Paused")).slice(0, 100)
  }));
  const selectMenus = options.length ? [new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-milestone")
      .setPlaceholder("Choose a milestone").addOptions(options)
  )] : [];
  return gamePayload(createGamePanel({
    title: "Creator Boost · milestones", eyebrow: "AVERO / CONFIG / CREATOR BOOST",
    sections, selectMenus,
    buttons: [
      { customId: "avero-config|creator-boost-milestone-add", label: "Add / edit milestone", style: ButtonStyle.Primary },
      { customId: "avero-config|creator-boost-milestone-role", label: "Set milestone role" },
      { customId: "avero-config|creator-boost", label: "Back to Creator Boost" }
    ],
    footer: "STAFF ONLY · SERVER-SCOPED", separators: true
  }));
}

export function buildCreatorBoostConfigPanel(settings, guildName) {
  const creator = settings.creatorBoostSettings ?? {};
  const roles = creator.reviewerRoleIds ?? [];
  return gamePayload(createGamePanel({
    title: "Creator Boost settings", eyebrow: "AVERO / CONFIG / CREATOR BOOST",
    description: "Customize Creator Boost for **" + guildName + "**. All settings are saved per server.",
    sections: [
      "**STATUS** · " + (creator.enabled === false ? "Paused" : "Enabled"),
      "**APPLICATION CHANNEL** · " + (creator.applicationChannelId ? "<#" + creator.applicationChannelId + ">" : "Not configured"),
      "**SHOWCASE CHANNEL** · " + (creator.showcaseChannelId ? "<#" + creator.showcaseChannelId + ">" : "Not configured"),
      "**REVIEWER ROLES** · " + (roles.length ? roles.map((id) => "<@&" + id + ">").join(", ") : "No roles selected · Admin or assigned /config staff")
    ],
    buttons: [
      { customId: "avero-config|creator-boost-toggle", label: creator.enabled === false ? "Enable Creator Boost" : "Pause Creator Boost" },
      { customId: "avero-config|creator-boost-reviewers", label: "Choose reviewer roles", style: ButtonStyle.Primary },
      { customId: "avero-config|creator-boost-application-channel", label: "Set application channel" },
      { customId: "avero-config|creator-boost-showcase-channel", label: "Set showcase channel" },
      { customId: "avero-config|creator-boost-overview", label: "Staff overview" },
      { customId: "avero-config|creator-boost-milestones", label: "Manage milestones" },
      { customId: "avero-config|creator-boost-revoke", label: "Revoke a reward", style: ButtonStyle.Danger },
      { customId: "avero-config|creator-boost-back", label: "Back to config" }
    ],
    footer: "SERVER-SCOPED • REVIEW PERMISSIONS CHECKED ON EVERY DECISION", separators: true
  }));
}

export function getLiveLeaderboardChannelPermissionError(channel, botMember) {
  const required = [
    ["View Channel", PermissionFlagsBits.ViewChannel],
    ["Send Messages", PermissionFlagsBits.SendMessages],
    ["Read Message History", PermissionFlagsBits.ReadMessageHistory]
  ];
  const permissions = channel?.permissionsFor?.(botMember);
  const missing = permissions
    ? required.filter(([, flag]) => !permissions.has(flag)).map(([name]) => name)
    : required.map(([name]) => name);
  if (!missing.length) return null;
  const channelLabel = channel?.name ? "#" + channel.name : "the selected channel";
  return "Avero is missing " + missing.join(", ") + " in " + channelLabel +
    ". Check this channel's permission overrides for Avero (SYSTEM III).";
}

export function selectedConfigUserId(interaction) {
  return interaction.users?.first()?.id ?? interaction.values?.[0] ?? null;
}

export function getCreatorBoostChannelPermissionError(channel, botMember) {
  const required = [
    ["View Channel", PermissionFlagsBits.ViewChannel],
    ["Send Messages", PermissionFlagsBits.SendMessages],
    ["Embed Links", PermissionFlagsBits.EmbedLinks]
  ];
  const permissions = channel?.permissionsFor?.(botMember);
  const missing = permissions
    ? required.filter(([, flag]) => !permissions.has(flag)).map(([name]) => name)
    : required.map(([name]) => name);
  if (!missing.length) return null;
  const channelLabel = channel?.name ? "#" + channel.name : "the selected channel";
  return "Avero is missing " + missing.join(", ") + " in " + channelLabel +
    ". Check this channel's permission overrides for Avero (SYSTEM III), not just the role's server-wide permissions.";
}

export async function finishCreatorBoostSelection(interaction, response, confirmation) {
  // Creator Boost settings are already Components V2. Never edit the source
  // message with legacy content/components; acknowledge it and send new
  // ephemeral follow-ups instead.
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferUpdate();
  }
  await interaction.followUp({
    content: confirmation,
    flags: MessageFlags.Ephemeral
  });
  await interaction.followUp({
    ...response,
    flags: (response.flags ?? 0) | MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
  });
}

export function buildConfigPanel(settings, guildName) {
  const themeLabel = THEME_LABELS[settings.profileTheme] || "Mono";
  const profileName = settings.profileName || "Avero";
  const profileBio = settings.profileBio || "No bio set.";
  const themeButtons = GUILD_PROFILE_THEMES.map((name) => ({
    customId: "avero-config|theme|" + name,
    label: (settings.profileTheme === name ? "✓ " : "") + THEME_LABELS[name],
    style: ButtonStyle.Secondary
  }));
  const roleBonusCount = Array.isArray(settings.roleBonusRules) ? settings.roleBonusRules.length : 0;
  return gamePayload(createGamePanel({
    title: getServerEmoji("admin", "⚙️") + " Avero control center",
    eyebrow: "SERVER SETTINGS",
    description: "**" + guildName + "**\nManage Avero with clear sections. Every setting here applies only to this server.",
    sections: [
      "**SYSTEM STATUS**\nGames: " + (settings.gamesEnabled ? "On" : "Paused") + " · Currency: " + (settings.currencyEnabled ? "On" : "Paused"),
      "**DAILY ECONOMY**\nDaily base: " + settings.dailyReward.toLocaleString("en-US") + " coins · Work range: " + settings.workMinReward.toLocaleString("en-US") + "–" + settings.workMaxReward.toLocaleString("en-US") + " coins",
      "**ROLE REWARD BONUSES & VOTE LIMITS**\n" + roleBonusCount + " custom reward and vote rule" + (roleBonusCount === 1 ? "" : "s") + " configured. Set daily rewards and higher reputation limits for roles or individual users.",
      "**ROLES & PERMISSIONS**\n" + (Array.isArray(settings.commandRolePermissions) ? settings.commandRolePermissions.length : 0) + " role access rule(s). Choose which Avero commands each server role can use.",
      "**CREATOR BOOST**\n" + (settings.creatorBoostSettings?.enabled === false ? "Paused" : "Enabled") + " · " + (settings.creatorBoostSettings?.reviewerRoleIds?.length ?? 0) + " reviewer role(s)",
      "**SERVER IDENTITY & APPEARANCE**\nName: " + profileName + " · Theme: **" + themeLabel + "**\n" + profileBio
    ],
    sectionButtons: [
      [
        { customId: "avero-config|toggle-games", label: settings.gamesEnabled ? "Pause games" : "Enable games" },
        { customId: "avero-config|toggle-currency", label: settings.currencyEnabled ? "Pause currency" : "Enable currency" }
      ],
      [{ customId: "avero-config|games", label: "Edit reward amounts" }],
      [
        { customId: "avero-config|role-bonuses", label: "Configure role bonuses" },
        { customId: "avero-config|live-boards", label: "Live leaderboards" },
        { customId: "avero-config|reaction-perks", label: "Reaction perks" }
      ],
      themeButtons
    ],
    buttons: [
      { customId: "avero-config|permissions-open", label: "Roles & permissions", style: ButtonStyle.Secondary },
      { customId: "avero-config|creator-boost", label: "Creator Boost settings", style: ButtonStyle.Secondary },
      { customId: "avero-config|profile", label: "Edit server identity" },
      { customId: "avero-config|diagnostics", label: "Diagnostics" }
    ],
    footer: "ADMIN OR ASSIGNED /CONFIG STAFF • SAFE, SERVER-SCOPED CONTROLS",
    separators: true
  }));
}
async function loadUploadedAvatar(attachment) {
  if (!attachment) return null;
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) throw new Error("Upload the image directly in Discord.");
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(attachment.contentType || "")) throw new Error("Profile artwork must be PNG, JPG, WEBP or GIF.");
  if (attachment.size > 8 * 1024 * 1024) throw new Error("Profile artwork must be under 8 MB.");
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Discord could not load that upload. Please try again.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) throw new Error("Profile artwork must be under 8 MB.");
  return buffer;
}
export async function buildDiagnosticsPanel(prisma, guildId, guildName) {
  const count = async (model, where) => typeof model?.count === "function" ? model.count({ where }) : null;
  const activeRules = await count(prisma.autoResponseRule, { guildId, enabled: true });
  const display = (value) => value === null ? "Unavailable" : value.toLocaleString("en-US");
  return gamePayload(createGamePanel({
    title: getServerEmoji("diagnostics", "🧪") + " Avero diagnostics",
    eyebrow: "AVERO / CONTROL CENTER",
    description: "Operational snapshot for **" + guildName + "**. Counts are server-scoped and do not expose member message content.",
    sections: [
      "**AUTOMATION**\nEnabled autoresponder rules · " + display(activeRules)
    ],
    buttons: [{ customId: "avero-config|diagnostics-back", label: "Back to config", style: ButtonStyle.Secondary }],
    footer: "ADMIN OR ASSIGNED /CONFIG STAFF • INTERNAL SERVER HEALTH",
    separators: true
  }));
}

export const configCommand = Object.freeze({
  data: Object.freeze({
    name: "config",
    description: "Open Manage Avero for this server.",
    options: [{ type: 11, name: "profile_image", description: "Optional image upload for Avero's server-specific avatar.", required: false }]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Config command requires a database client.");
    if (!await canManage(interaction, prisma)) {
      await interaction.reply({ content: "You need Administrator or a staff role granted /config access in Roles & Permissions.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    const uploaded = interaction.options.getAttachment("profile_image");
    if (uploaded) {
      const avatar = await loadUploadedAvatar(uploaded);
      await interaction.guild.members.editMe({ avatar });
    }
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    if (uploaded) await interaction.followUp({ content: "✓ Uploaded artwork applied to Avero's avatar in this server only.", flags: MessageFlags.Ephemeral });
  }
});
export async function handleConfigButton(interaction, prisma) {
  if (!interaction.customId?.startsWith("avero-config|")) return false;
  if (!interaction.guildId || !await canManage(interaction, prisma)) {
    await interaction.reply({ content: "You need Administrator or a staff role granted /config access in Roles & Permissions.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const parts = interaction.customId.split("|");
  const action = parts[1];
  const value = parts[2];
  if (action?.startsWith("permissions-")) return handleCommandPermissionsButton(interaction, prisma);
  if (action === "creator-boost") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildCreatorBoostConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "creator-boost-toggle") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const current = settings.creatorBoostSettings ?? {};
    await updateGuildSettings(prisma, interaction.guildId, { creatorBoostSettings: { ...current, enabled: current.enabled === false } });
    const next = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildCreatorBoostConfigPanel(next, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "creator-boost-reviewers") {
    await interaction.reply({ content: "Choose all roles that may approve or reject applications. If no roles are selected, Manage Server is required.", components: [new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-reviewers").setPlaceholder("Choose reviewer roles").setMinValues(0).setMaxValues(25))], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-application-channel" || action === "creator-boost-showcase-channel") {
    const key = action.endsWith("application-channel") ? "applicationChannelId" : "showcaseChannelId";
    await interaction.reply({ content: "Choose the " + (key === "applicationChannelId" ? "private staff application" : "creator showcase") + " channel.", components: [new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-channel|" + key).setPlaceholder("Choose a text channel").setMinValues(1).setMaxValues(1).setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement]))], flags: MessageFlags.Ephemeral });
    return true;
  }

  if (action === "creator-boost-overview") {
    await interaction.deferUpdate();
    await interaction.editReply(await creatorBoostStaffOverview(prisma, interaction.guildId));
    return true;
  }
  if (action === "creator-boost-milestones") {
    await interaction.deferUpdate();
    await interaction.editReply(await creatorBoostMilestonesPanel(prisma, interaction.guildId));
    return true;
  }
  if (action === "creator-boost-milestone-add") {
    const modal = new ModalBuilder().setCustomId("avero-config-modal|creator-boost-milestone").setTitle("Add / edit milestone");
    modal.addComponents(
      textInput("key", "Key (e.g. first-10-videos)", "", { required: true, maxLength: 40 }),
      textInput("name", "Milestone name", "", { required: true, maxLength: 80 }),
      textInput("metric", "Metric: videos or invites", "videos", { required: true, maxLength: 10 }),
      textInput("threshold", "Required count (1–1000000)", "10", { required: true, maxLength: 7 }),
      textInput("coins", "Coin reward (0–100000)", "0", { required: true, maxLength: 6 })
    );
    await interaction.showModal(modal);
    return true;
  }
  if (action === "creator-boost-milestone-role") {
    const milestones = await listCreatorRewardMilestones(prisma, interaction.guildId);
    if (!milestones.length) {
      await interaction.reply({ content: "Create a milestone first.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const menu = new StringSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-role-milestone")
      .setPlaceholder("Choose a milestone").addOptions(milestones.slice(0, 25).map((m) => ({ label: m.name.slice(0, 100), value: m.key })));
    await interaction.reply({ content: "Choose the milestone that should grant a role.", components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-revoke") {
    await interaction.reply({ content: "Choose the member whose Creator Boost reward should be revoked.", components: [userSelectRow("avero-config-select|creator-boost-revoke-user", "Choose a server member")], flags: MessageFlags.Ephemeral });
    return true;
  }

  if (action === "creator-boost-role-clear") {
    const key = value;
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) { await interaction.reply({ content: "That milestone is no longer available.", flags: MessageFlags.Ephemeral }); return true; }
    await saveCreatorRewardMilestone(prisma, interaction.guildId, {
      key, name: item.name, metric: item.metric, threshold: item.threshold,
      roleId: null, coins: item.coins, enabled: item.enabled
    });
    await interaction.reply({ content: "Removed the role reward from **" + item.name + "**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-milestone-toggle") {
    const key = value;
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) {
      await interaction.reply({ content: "That milestone is no longer available.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await saveCreatorRewardMilestone(prisma, interaction.guildId, {
      key, name: item.name, metric: item.metric, threshold: item.threshold,
      roleId: item.roleId, coins: item.coins, enabled: !item.enabled
    });
    await interaction.deferUpdate();
    await interaction.editReply(await creatorBoostMilestonesPanel(prisma, interaction.guildId));
    return true;
  }
  if (action === "creator-boost-back") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "live-boards" || action === "live-back") {
    await interaction.deferUpdate();
    if (action === "live-back") { const settings = await getGuildSettings(prisma, interaction.guildId); await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server")); }
    else await interaction.editReply(await buildLiveLeaderboardPanel(prisma, interaction.guildId));
    return true;
  }
  if (action === "live-channel") {
    const key = value;
    if (!["daily", "weekly"].includes(key)) { await interaction.reply({ content: "Invalid leaderboard selection.", flags: MessageFlags.Ephemeral }); return true; }
    await interaction.reply({ content: "Select the text channel where Avero should maintain the " + key + " combined voice + chat leaderboard.", components: [liveBoardChannelSelectRow("avero-config-select|live-channel|" + key, "Choose leaderboard channel")], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "live-rewards" || action === "live-reward-boards") {
    await interaction.deferUpdate();
    await interaction.editReply(liveRewardBoardPicker());
    return true;
  }
  if (action === "live-reward-position" || action === "live-reward-role" || action === "live-reward-item") {
    const [, , periodType, metric, position] = parts;
    await interaction.deferUpdate();
    const panel = action === "live-reward-role"
      ? await liveRewardRolePicker(prisma, interaction.guildId, periodType, metric, Number(position))
      : action === "live-reward-item"
        ? await liveRewardItemPicker(prisma, interaction.guildId, periodType, metric, Number(position))
        : await liveRewardPositionPanel(prisma, interaction.guildId, periodType, metric, Number(position));
    await interaction.editReply(panel);
    return true;
  }
  if (action === "live-reward-currency") {
    const [, , periodType, metric, position] = parts;
    const setting = await getLiveBoardSetting(prisma, interaction.guildId);
    const rule = liveRewardRule(Array.isArray(setting.rewardRules) ? setting.rewardRules : [], periodType, metric, Number(position));
    const modal = new ModalBuilder().setCustomId("avero-config-modal|live-reward-currency|" + periodType + "|" + metric + "|" + position).setTitle("Currency · Place #" + position);
    modal.addComponents(
      textInput("coins", "Coins to award (0–1000000)", rule.coins ?? 0, { required: true, maxLength: 10 }),
      textInput("gems", "Gems to award (0–1000000)", rule.gems ?? 0, { required: true, maxLength: 10 })
    );
    await interaction.showModal(modal);
    return true;
  }
  if (action === "live-reward-clear") {
    const [, , periodType, metric, position] = parts;
    await interaction.deferUpdate();
    const setting = await getLiveBoardSetting(prisma, interaction.guildId);
    const rules = (Array.isArray(setting.rewardRules) ? setting.rewardRules : []).filter((rule) =>
      !(rule.periodType === periodType && rule.metric === metric && rule.position === Number(position)));
    await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { rewardRules: rules } });
    await interaction.editReply(await liveRewardPositionPanel(prisma, interaction.guildId, periodType, metric, Number(position)));
    return true;
  }
  if (action === "role-bonuses") {
    await interaction.deferUpdate();
    await interaction.editReply(await buildRoleBonusesPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "bonus-add" || action === "bonus-remove") {
    await interaction.reply({
      content: action === "bonus-remove" ? "Choose the role rule to remove." : "Choose a regular server role to configure its daily rewards and/or reputation vote limit.",
      components: [roleSelectRow("avero-config-select|bonus-role|" + (action === "bonus-remove" ? "remove" : "edit"), "Select a server role")],
      flags: MessageFlags.Ephemeral
    });
    return true;
  }
  if (action === "bonus-user-add" || action === "bonus-user-remove") {
    await interaction.reply({
      content: action === "bonus-user-remove" ? "Choose the member whose personal vote limit should be removed." : "Choose a member and set their personal reputation votes per day (3–50).",
      components: [userSelectRow("avero-config-select|bonus-user|" + (action === "bonus-user-remove" ? "remove" : "edit"), "Select a server member")],
      flags: MessageFlags.Ephemeral
    });
    return true;
  }
  if (action === "bonus-back") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "diagnostics") {
    await interaction.deferUpdate();
    await interaction.editReply(await buildDiagnosticsPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "diagnostics-back") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "theme") {
    if (!GUILD_PROFILE_THEMES.includes(value)) {
      await interaction.reply({ content: "That profile theme is unavailable.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.deferUpdate();
    await updateGuildSettings(prisma, interaction.guildId, { profileTheme: value });
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "toggle-games" || action === "toggle-currency") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const field = action === "toggle-games" ? "gamesEnabled" : "currencyEnabled";
    await updateGuildSettings(prisma, interaction.guildId, { [field]: !settings[field] });
    const next = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(next, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "reaction-perks") {
    // Acknowledge the component before database reads; otherwise a slow DB can
    // exceed Discord's 3-second interaction response deadline.
    await interaction.deferUpdate();
    const panel = await buildReactionPerksPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server");
    await interaction.editReply(panel);
    return true;
  }
  if (action === "reaction-ignore" || action === "reaction-allow") {
    const mode = action === "reaction-ignore" ? "ignore" : "allow";
    await interaction.reply({
      content: mode === "ignore"
        ? "Select up to 25 text channels where reaction perks should be disabled."
        : "Select up to 25 ignored channels to allow reactions in again.",
      components: [channelSelectRow("avero-config-select|reaction-" + mode + "-channels", "Choose text channels")],
      flags: MessageFlags.Ephemeral
    });
    return true;
  }
  if (action === "reaction-toggle") {
    await interaction.deferUpdate();
    const settings = await getAutoReactionSettings(prisma, interaction.guildId);
    await updateAutoReactionSettings(prisma, interaction.guildId, { enabled: !settings.enabled });
    await interaction.editReply(await buildReactionPerksPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "reaction-add-user" || action === "reaction-remove-user") {
    await showReactionUserPicker(interaction, action === "reaction-remove-user" ? "remove" : "add");
    return true;
  }
  if (action === "reaction-add" || action === "reaction-remove") {
    await showReactionRolePicker(interaction, action === "reaction-remove" ? "remove" : "add");
    return true;
  }
  if (action === "reaction-back") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (!["games", "roles", "profile"].includes(action)) {
    await interaction.reply({ content: "That settings page is no longer available.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const settings = await getGuildSettings(prisma, interaction.guildId);
  await interaction.showModal(configModal(action, settings));
  return true;
}
export async function handleConfigModal(interaction, prisma) {
  if (!interaction.customId?.startsWith("avero-config-modal|")) return false;
  if (!interaction.guildId || !await canManage(interaction, prisma)) {
    await interaction.reply({ content: "You need Administrator or a staff role granted /config access in Roles & Permissions.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const [, kind, modalRoleId] = interaction.customId.split("|");

  if (kind === "creator-boost-milestone") {
    const key = interaction.fields.getTextInputValue("key").trim().toLowerCase();
    const name = interaction.fields.getTextInputValue("name").trim();
    const metric = interaction.fields.getTextInputValue("metric").trim().toLowerCase();
    const thresholdRaw = interaction.fields.getTextInputValue("threshold").trim();
    const coinsRaw = interaction.fields.getTextInputValue("coins").trim();
    const threshold = Number(thresholdRaw), coins = Number(coinsRaw);
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(key)) throw new Error("Use a 2–40 character key with letters, numbers, dashes or underscores.");
    if (!name || name.length > 80) throw new Error("Enter a milestone name (max 80 characters).");
    if (!["videos", "invites"].includes(metric)) throw new Error("Metric must be videos or invites.");
    if (!/^\d+$/.test(thresholdRaw) || !Number.isSafeInteger(threshold) || threshold < 1 || threshold > 1000000) throw new Error("Threshold must be 1–1,000,000.");
    if (!/^\d+$/.test(coinsRaw) || !Number.isSafeInteger(coins) || coins < 0 || coins > 100000) throw new Error("Coins must be 0–100,000.");
    const existing = await prisma.creatorRewardMilestone.findUnique({ where: { guildId_key: { guildId: interaction.guildId, key } } });
    const saved = await saveCreatorRewardMilestone(prisma, interaction.guildId, {
      key, name, metric, threshold, roleId: existing?.roleId ?? null, coins,
      enabled: existing?.enabled ?? true
    });
    await interaction.reply({ content: "Saved **" + saved.name + "**. Use **Set milestone role** in Config → Creator Boost to add a role reward.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "live-reward-currency") {
    const [, , periodType, metric, positionRaw] = interaction.customId.split("|");
    const position = Number(positionRaw);
    if (!["daily", "weekly"].includes(periodType) || !["voice", "chat"].includes(metric) || !Number.isInteger(position) || position < 1 || position > 10) throw new Error("That placement selection expired. Reopen the reward editor.");
    const parseAmount = (field, label) => {
      const raw = interaction.fields.getTextInputValue(field).trim(), value = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 0 || value > 1000000) throw new Error(label + " must be a whole number from 0 to 1,000,000.");
      return value;
    };
    const coins = parseAmount("coins", "Coins"), gems = parseAmount("gems", "Gems");
    const setting = await getLiveBoardSetting(prisma, interaction.guildId);
    const rules = Array.isArray(setting.rewardRules) ? setting.rewardRules : [];
    const existing = liveRewardRule(rules, periodType, metric, position);
    const next = rules.filter((rule) => !(rule.periodType === periodType && rule.metric === metric && rule.position === position));
    if (existing.roleId || existing.itemId || coins || gems) next.push({ ...existing, periodType, metric, position, coins, gems });
    await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { rewardRules: next } });
    await interaction.reply({ content: "Saved currency rewards for " + periodType + " " + metric + " place #" + position + ": **" + coins.toLocaleString("en-US") + " coins** and **" + gems.toLocaleString("en-US") + " gems**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "role-bonus" || kind === "user-vote-limit") {
    const targetId = modalRoleId;
    if (!ROLE_ID_PATTERN.test(targetId || "")) throw new Error("That role or member selection expired. Please choose it again.");
    const isUser = kind === "user-vote-limit";
    const target = isUser
      ? await interaction.guild.members.fetch(targetId).catch(() => null)
      : await interaction.guild.roles.fetch(targetId).catch(() => null);
    if (!target || (!isUser && (target.id === interaction.guild.id || target.managed))) {
      throw new Error(isUser ? "Choose a current server member." : "Choose a regular server role that Avero can recognize.");
    }
    const parseInteger = (field, min, max, label) => {
      const raw = interaction.fields.getTextInputValue(field).trim();
      const value = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new Error(label + " must be a whole number from " + min + " to " + max + ".");
      }
      return value;
    };
    const voteLimit = parseInteger("voteLimit", 3, 50, "Reputation votes per day");
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const key = isUser ? "userId" : "roleId";
    const rules = (Array.isArray(settings.roleBonusRules) ? settings.roleBonusRules : [])
      .filter((rule) => rule[key] !== targetId);
    if (isUser) {
      rules.push({ userId: targetId, coins: 0, gems: 0, voteLimit });
      await updateGuildSettings(prisma, interaction.guildId, { roleBonusRules: rules });
      await interaction.reply({ content: "Saved a personal reputation allowance of **" + voteLimit + " votes per UTC day** for " + target.toString() + ".", flags: MessageFlags.Ephemeral });
      return true;
    }
    const coins = parseInteger("bonusCoins", 0, 100000, "Daily bonus coins");
    const gems = parseInteger("bonusGems", 0, 100000, "Daily bonus gems");
    if (coins === 0 && gems === 0 && voteLimit === 3) throw new Error("Set a coin bonus, a gem bonus, or a reputation vote limit higher than 3.");
    rules.push({ roleId: targetId, coins, gems, ...(voteLimit > 3 ? { voteLimit } : {}) });
    await updateGuildSettings(prisma, interaction.guildId, { roleBonusRules: rules });
    await interaction.reply({ content: "Saved rule for " + target.toString() + ": **" + coins.toLocaleString("en-US") + " coins**, **" + gems.toLocaleString("en-US") + " gems**, and **" + voteLimit + " reputation votes per UTC day**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "reaction-emoji") {
    const parts = interaction.customId.split("|");
    const isUser = parts[3] === "user";
    const targetId = isUser ? parts[4] : modalRoleId;
    if (!ROLE_ID_PATTERN.test(targetId || "")) throw new Error("That target selection expired. Please start again.");
    const role = isUser ? null : await interaction.guild.roles.fetch(targetId).catch(() => null);
    const member = isUser ? await interaction.guild.members.fetch(targetId).catch(() => null) : null;
    if (isUser ? !member : (!role || role.id === interaction.guild.id || role.managed)) throw new Error("That target is no longer available. Please start again.");
    const parsed = normalizeReactionEmoji(interaction.fields.getTextInputValue("reactionEmoji"));
    let emoji = parsed.value;
    if (parsed.kind === "custom") {
      const customEmoji = resolveSharedCustomEmoji(interaction.client, parsed.id);
      if (!customEmoji || !customEmoji.available) throw new TypeError("Avero couldn't find that custom emoji in any server it shares. Paste its full Discord emoji markup and make sure its server is available to Avero.");
      emoji = customEmoji.toString();
    }
    if (isUser) await upsertAutoReactionUserPerk(prisma, interaction.guildId, targetId, emoji);
    else await upsertAutoReactionRolePerk(prisma, interaction.guildId, targetId, emoji);
    await interaction.reply({ content: "Saved reaction perk: " + (isUser ? member.toString() : role.toString()) + " → " + emoji + ". Avero accepts one Unicode or shared custom emoji.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "reaction-add") {
    const roleId = interaction.fields.getTextInputValue("reactionRoleId").trim();
    if (!ROLE_ID_PATTERN.test(roleId)) throw new Error("Enter a valid Discord role ID.");
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role) throw new Error("I couldn't find that role in this server.");
    const parsed = normalizeReactionEmoji(interaction.fields.getTextInputValue("reactionEmoji"));
    let emoji = parsed.value;
    if (parsed.kind === "custom") {
      const customEmoji = resolveSharedCustomEmoji(interaction.client, parsed.id);
      if (!customEmoji || !customEmoji.available) {
        throw new TypeError("Avero couldn't find that custom emoji in any server it shares. Paste its full Discord emoji markup and make sure its server is available to Avero.");
      }
      emoji = customEmoji.toString();
    }
    await upsertAutoReactionRolePerk(prisma, interaction.guildId, roleId, emoji);
    await interaction.reply({ content: "Reaction perk saved for " + role.toString() + " → " + emoji + ". It triggers only when this member mentions another user.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "reaction-remove") {
    const roleId = interaction.fields.getTextInputValue("reactionRoleId").trim();
    if (!ROLE_ID_PATTERN.test(roleId)) throw new Error("Enter a valid Discord role ID.");
    const removed = await removeAutoReactionRolePerk(prisma, interaction.guildId, roleId);
    await interaction.reply({ content: removed ? "Reaction perk removed." : "That role had no reaction perk.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "games") {
    const parseAmount = (id) => {
      const value = Number(interaction.fields.getTextInputValue(id).trim());
      if (!Number.isSafeInteger(value) || value < 1 || value > 100000) throw new Error(id + " must be between 1 and 100000.");
      return value;
    };
    await updateGuildSettings(prisma, interaction.guildId, {
      dailyReward: parseAmount("dailyReward"),
      workMinReward: parseAmount("workMinReward"),
      workMaxReward: parseAmount("workMaxReward")
    });
    await interaction.reply({ content: "Reward settings saved. You can pause games or currency from the dashboard.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "roles") {
    const values = {};
    for (const field of ["boosterRoleId", "funderRoleId", "voterRoleId"]) {
      const id = interaction.fields.getTextInputValue(field).trim();
      if (id && !ROLE_ID_PATTERN.test(id)) throw new Error(field + " must be a valid role ID.");
      if (id && !await interaction.guild.roles.fetch(id).catch(() => null)) throw new Error("I couldn't find role " + id + " in this server.");
      values[field] = id || null;
    }
    await updateGuildSettings(prisma, interaction.guildId, values);
    await interaction.reply({ content: "Role perks saved.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "profile") {
    const profileName = interaction.fields.getTextInputValue("profileName").trim();
    const profileBio = interaction.fields.getTextInputValue("profileBio").trim();
    if (profileName.length > 32 || profileBio.length > 190) throw new Error("Profile name or bio is too long.");
    await updateGuildSettings(prisma, interaction.guildId, {
      profileName: profileName || null,
      profileBio: profileBio || null
    });
    if (profileName) await interaction.guild.members.editMe({ nick: profileName });
    await interaction.reply({ content: "Server profile updated. This only changes Avero in this server.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await interaction.reply({ content: "That settings page is no longer available.", flags: MessageFlags.Ephemeral });
  return true;
}
export const AVERO_SUPPORT_URL = SUPPORT_URL;


export async function handleConfigSelect(interaction, prisma) {
  if (!interaction.customId?.startsWith("avero-config-select|")) return false;
  if (!interaction.guildId || !await canManage(interaction, prisma)) {
    await interaction.reply({ content: "You need Administrator or a staff role granted /config access in Roles & Permissions.", flags: MessageFlags.Ephemeral });
    return true;
  }

  const parts = interaction.customId.split("|");
  const [, action, extra, metric, positionRaw] = parts;
  if (action?.startsWith("permissions-")) return handleCommandPermissionsSelect(interaction, prisma);

  if (action === "creator-boost-milestone") {
    const key = interaction.values?.[0];
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) { await interaction.reply({ content: "That milestone is no longer available.", flags: MessageFlags.Ephemeral }); return true; }
    await interaction.reply({
      content: "**" + item.name + "** · " + item.threshold + " " + item.metric + "\nStatus: " + (item.enabled ? "Enabled" : "Paused") + ".",
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("avero-config|creator-boost-milestone-toggle|" + key).setLabel(item.enabled ? "Pause milestone" : "Enable milestone").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("avero-config|creator-boost-role-clear|" + key).setLabel("Remove role reward").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("avero-config|creator-boost-milestones").setLabel("Back to milestones")
      )],
      flags: MessageFlags.Ephemeral
    });
    return true;
  }
  if (action === "creator-boost-role-milestone") {
    const key = interaction.values?.[0];
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) { await interaction.reply({ content: "That milestone is no longer available.", flags: MessageFlags.Ephemeral }); return true; }
    await interaction.reply({ content: "Choose the role to grant for **" + item.name + "**.", components: [roleSelectRow("avero-config-select|creator-boost-role|" + key, "Choose reward role")], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-role") {
    const key = extra, roleId = interaction.values?.[0];
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe().catch(() => null);
    if (!role || role.managed || role.id === interaction.guildId || !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) throw new Error("Avero cannot grant that role. Check Manage Roles and role order.");
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) throw new Error("That milestone is no longer available.");
    await saveCreatorRewardMilestone(prisma, interaction.guildId, {
      key, name: item.name, metric: item.metric, threshold: item.threshold,
      roleId: role.id, coins: item.coins, enabled: item.enabled
    });
    await interaction.reply({ content: "Saved " + role.toString() + " as the reward role for **" + item.name + "**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-revoke-user") {
    const userId = selectedConfigUserId(interaction);
    const milestones = await listCreatorRewardMilestones(prisma, interaction.guildId);
    if (!milestones.length) { await interaction.reply({ content: "No milestones are configured.", flags: MessageFlags.Ephemeral }); return true; }
    const menu = new StringSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-revoke-milestone|" + userId)
      .setPlaceholder("Choose the reward to revoke").addOptions(milestones.slice(0, 25).map((m) => ({ label: m.name.slice(0, 100), value: m.key })));
    await interaction.reply({ content: "Choose which milestone reward to revoke from <@" + userId + ">.", components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-revoke-milestone") {
    const userId = extra, key = interaction.values?.[0];
    const result = await revokeCreatorMilestone(prisma, { guildId: interaction.guildId, userId, milestoneKey: key, reviewerId: interaction.user.id });
    if (!result.revoked) {
      const message = result.reason === "missing_milestone" ? "That milestone does not exist." : result.reason === "missing_grant" ? "That member has not earned this reward." : "That reward was already revoked.";
      await interaction.reply({ content: message, flags: MessageFlags.Ephemeral }); return true;
    }
    await processCreatorMilestoneRewards(interaction.guild, prisma, userId);
    await interaction.reply({ content: "Reward revoked from <@" + userId + ">. " + result.coinsReversed + " unspent coins reversed." + (result.coinsNotRecovered ? " " + result.coinsNotRecovered + " spent coins could not be recovered." : ""), flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-reviewers" || action === "creator-boost-channel") {
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const current = settings.creatorBoostSettings ?? { enabled: true, reviewerRoleIds: [] };
    if (action === "creator-boost-reviewers") {
      const roleIds = interaction.values ?? [];
      for (const roleId of roleIds) {
        const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
        if (!role || role.managed || role.id === interaction.guildId) throw new Error("Choose regular roles from this server.");
      }
      await updateGuildSettings(prisma, interaction.guildId, { creatorBoostSettings: { ...current, reviewerRoleIds: roleIds } });
    } else {
      const key = extra, channelId = interaction.values?.[0];
      if (!["applicationChannelId", "showcaseChannelId"].includes(key)) throw new Error("That channel selection expired.");
      const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased?.() || !channel.messages) throw new Error("Choose a standard text or announcement channel.");
      if (key === "applicationChannelId" && interaction.guild.roles.everyone.permissionsIn(channel).has(PermissionFlagsBits.ViewChannel)) throw new Error("The application channel must be private.");
      const botMember = await interaction.guild.members.fetchMe();
      const permissionError = getCreatorBoostChannelPermissionError(channel, botMember);
      if (permissionError) throw new Error(permissionError);
      await updateGuildSettings(prisma, interaction.guildId, { creatorBoostSettings: { ...current, [key]: channel.id } });
    }
    const next = await getGuildSettings(prisma, interaction.guildId);
    const response = buildCreatorBoostConfigPanel(next, interaction.guild?.name ?? "this server");
    const confirmation = action === "creator-boost-reviewers"
      ? "Creator Boost reviewer roles saved."
      : "Creator Boost channel saved.";
    await finishCreatorBoostSelection(interaction, response, confirmation);
    return true;
  }
  if (action === "live-reward-board") {
    const periodType = interaction.values?.[0];
    if (!["daily", "weekly"].includes(periodType)) {
      await interaction.reply({ content: "Choose one of the two live boards.", flags: MessageFlags.Ephemeral }); return true;
    }
    await interaction.update(liveRewardMetricPicker(periodType)); return true;
  }
  if (action === "live-reward-metric") {
    const periodType = extra;
    const selectedMetric = interaction.values?.[0];
    if (!["daily", "weekly"].includes(periodType) || !["voice", "chat"].includes(selectedMetric)) {
      await interaction.reply({ content: "Choose a valid board section.", flags: MessageFlags.Ephemeral }); return true;
    }
    await interaction.update(await liveRewardPositionPanel(prisma, interaction.guildId, periodType, selectedMetric, 1)); return true;
  }
  if (action === "live-reward-position") {
    const position = Number(interaction.values?.[0]);
    if (!["daily", "weekly"].includes(extra) || !["voice", "chat"].includes(metric) || !Number.isInteger(position) || position < 1 || position > 10) {
      await interaction.reply({ content: "Choose a valid placement.", flags: MessageFlags.Ephemeral }); return true;
    }
    await interaction.update(await liveRewardPositionPanel(prisma, interaction.guildId, extra, metric, position)); return true;
  }
  if (action === "live-reward-role" || action === "live-reward-item") {
    const periodType = extra, selectedMetric = metric, position = Number(positionRaw), selectedId = interaction.values?.[0];
    if (!["daily", "weekly"].includes(periodType) || !["voice", "chat"].includes(selectedMetric) || !Number.isInteger(position) || position < 1 || position > 10) {
      await interaction.reply({ content: "That reward selection expired. Reopen the reward editor.", flags: MessageFlags.Ephemeral }); return true;
    }
    const setting = await getLiveBoardSetting(prisma, interaction.guildId);
    const rules = Array.isArray(setting.rewardRules) ? setting.rewardRules : [];
    const key = { periodType, metric: selectedMetric, position };
    const existing = liveRewardRule(rules, periodType, selectedMetric, position);
    if (action === "live-reward-role") {
      const role = await interaction.guild.roles.fetch(selectedId).catch(() => null);
      const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe().catch(() => null);
      if (!role || role.managed || role.id === interaction.guild.id || !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) {
        await interaction.reply({ content: "That role cannot be granted. Avero needs Manage Roles and its highest role must be above the selected role.", flags: MessageFlags.Ephemeral }); return true;
      }
      const next = [...rules.filter((rule) => !(rule.periodType === periodType && rule.metric === selectedMetric && rule.position === position)), { ...existing, ...key, roleId: role.id }];
      await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { rewardRules: next } });
    } else {
      const item = SHOP_ITEMS.find((candidate) => candidate.id === selectedId && !candidate.hidden && candidate.category !== "legacy_badges");
      if (!item) { await interaction.reply({ content: "That shop item is unavailable.", flags: MessageFlags.Ephemeral }); return true; }
      const next = [...rules.filter((rule) => !(rule.periodType === periodType && rule.metric === selectedMetric && rule.position === position)), { ...existing, ...key, itemId: item.id }];
      await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { rewardRules: next } });
    }
    await interaction.update(await liveRewardPositionPanel(prisma, interaction.guildId, periodType, selectedMetric, position)); return true;
  }
  if (action === "live-channel") {
    const key = extra;
    const channelId = interaction.values?.[0];
    if (!["daily", "weekly"].includes(key) || !ROLE_ID_PATTERN.test(channelId || "")) {
      await (interaction.deferred ? interaction.editReply({ content: "Invalid channel selection.", components: [] }) : interaction.update({ content: "Invalid channel selection.", components: [] }));
      return true;
    }
    const selectedChannel = await interaction.guild.channels.fetch(channelId).catch(() => null);
    if (!selectedChannel?.isTextBased?.() || !selectedChannel.messages) {
      await (interaction.deferred ? interaction.editReply({ content: "Choose a standard text or announcement channel.", components: [] }) : interaction.update({ content: "Choose a standard text or announcement channel.", components: [] }));
      return true;
    }
    const botMember = await interaction.guild.members.fetchMe();
    const permissionError = getLiveLeaderboardChannelPermissionError(selectedChannel, botMember);
    if (permissionError) {
      await (interaction.deferred ? interaction.editReply({ content: permissionError, components: [] }) : interaction.update({ content: permissionError, components: [] }));
      return true;
    }
    const setting = await prisma.activityBoardSetting.upsert({ where: { guildId: interaction.guildId }, create: { guildId: interaction.guildId }, update: {} });
    const previousChannelId = setting[key + "ChannelId"];
    const previousMessageId = setting[key + "MessageId"];
    if (previousChannelId && previousMessageId && previousChannelId !== channelId) {
      const previousChannel = await interaction.client.channels.fetch(previousChannelId).catch(() => null);
      const previousMessage = previousChannel?.messages ? await previousChannel.messages.fetch(previousMessageId).catch(() => null) : null;
      if (previousMessage) await previousMessage.delete().catch(() => {});
    }
    await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { [key + "ChannelId"]: channelId, ...(previousChannelId !== channelId ? { [key + "MessageId"]: null } : {}) } });
    await (interaction.deferred ? interaction.editReply({ content: "Saved the " + key + " leaderboard channel. Avero will create or update one persistent post there.", components: [] }) : interaction.update({ content: "Saved the " + key + " leaderboard channel. Avero will create or update one persistent post there.", components: [] }));
    return true;
  }
  if (action === "bonus-role" || action === "bonus-user") {
    const targetId = action === "bonus-user" ? selectedConfigUserId(interaction) : interaction.values?.[0];
    const mode = extra;
    if (!["edit", "remove"].includes(mode) || !ROLE_ID_PATTERN.test(targetId || "")) {
      const finish = interaction.deferred ? interaction.editReply.bind(interaction) : interaction.update.bind(interaction);
      await finish({ content: "That role or member selection was invalid.", components: [] });
      return true;
    }
    const isUser = action === "bonus-user";
    const target = isUser
      ? await interaction.guild.members.fetch(targetId).catch(() => null)
      : await interaction.guild.roles.fetch(targetId).catch(() => null);
    if (!target || (!isUser && (target.id === interaction.guild.id || target.managed))) {
      const finish = interaction.deferred ? interaction.editReply.bind(interaction) : interaction.update.bind(interaction);
      await finish({ content: isUser ? "Choose a current server member." : "Choose a regular server role.", components: [] });
      return true;
    }
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const rules = Array.isArray(settings.roleBonusRules) ? settings.roleBonusRules : [];
    const key = isUser ? "userId" : "roleId";
    if (mode === "remove") {
      const next = rules.filter((rule) => rule[key] !== targetId);
      await updateGuildSettings(prisma, interaction.guildId, { roleBonusRules: next });
      const finish = interaction.deferred ? interaction.editReply.bind(interaction) : interaction.update.bind(interaction);
      await finish({ content: next.length === rules.length ? target.toString() + " did not have a configured rule." : "Removed the custom reward/vote rule for " + target.toString() + ".", components: [] });
      return true;
    }
    const existing = rules.find((rule) => rule[key] === targetId);
    const modal = new ModalBuilder()
      .setCustomId("avero-config-modal|" + (isUser ? "user-vote-limit|" : "role-bonus|") + targetId)
      .setTitle(isUser ? "Personal reputation vote limit" : "Role rewards & vote limit");
    if (isUser) {
      modal.addComponents(textInput("voteLimit", "Reputation votes per UTC day (3–50)", existing?.voteLimit ?? 3, { required: true, maxLength: 2 }));
    } else {
      modal.addComponents(
        textInput("bonusCoins", "Daily bonus coins (0–100000)", existing?.coins ?? 0, { required: true }),
        textInput("bonusGems", "Daily bonus gems (0–100000)", existing?.gems ?? 0, { required: true }),
        textInput("voteLimit", "Reputation votes per UTC day (3–50)", existing?.voteLimit ?? 3, { required: true, maxLength: 2 })
      );
    }
    await interaction.showModal(modal);
    return true;
  }
  if (action === "reaction-cancel" || action === "reaction-user-cancel") {
    await interaction.update({ content: "Reaction perk editing cancelled.", components: [] });
    return true;
  }

  if (action === "reaction-ignore-channels" || action === "reaction-allow-channels") {
    const settings = await getAutoReactionSettings(prisma, interaction.guildId);
    const selected = [...new Set((interaction.values || []).filter((id) => ROLE_ID_PATTERN.test(id)))];
    const ignoredChannelIds = action === "reaction-ignore-channels"
      ? [...new Set([...settings.ignoredChannelIds, ...selected])]
      : settings.ignoredChannelIds.filter((id) => !selected.includes(id));
    await updateAutoReactionSettings(prisma, interaction.guildId, { ignoredChannelIds });
    await interaction.update({ content: action === "reaction-ignore-channels" ? "Saved ignored channels. Reaction perks will skip those channels." : "Selected channels are allowed again.", components: [] });
    return true;
  }

  if (action === "reaction-user-paste") {
    if (!ROLE_ID_PATTERN.test(extra || "")) {
      await interaction.reply({ content: "That member selection was invalid.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const member = await interaction.guild.members.fetch(extra).catch(() => null);
    if (!member) {
      await interaction.reply({ content: "That member is no longer available.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const input = new TextInputBuilder().setCustomId("reactionEmoji").setLabel("Paste one emoji").setPlaceholder("🔥 or <:name:id>").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
    await interaction.showModal(new ModalBuilder().setCustomId("avero-config-modal|reaction-emoji|user|" + extra).setTitle("Paste reaction emoji").addComponents(new ActionRowBuilder().addComponents(input)));
    return true;
  }

  if (action === "reaction-paste") {
    const roleId = extra;
    if (!ROLE_ID_PATTERN.test(roleId || "")) {
      await interaction.reply({ content: "That role selection was invalid. Please start again.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.id === interaction.guild.id || role.managed) {
      await interaction.reply({ content: "That role is no longer available. Please start again.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.showModal(reactionEmojiModal(roleId));
    return true;
  }

  if (action === "reaction-user") {
    const mode = extra;
    const userId = selectedConfigUserId(interaction);
    if (!["add", "remove"].includes(mode) || !ROLE_ID_PATTERN.test(userId || "")) {
      await interaction.update({ content: "That member selection was invalid.", components: [] }); return true;
    }
    const member = await interaction.guild.members.fetch(userId).catch(() => null);
    if (!member) { await interaction.update({ content: "That member is no longer in this server.", components: [] }); return true; }
    if (mode === "remove") {
      const removed = await removeAutoReactionUserPerk(prisma, interaction.guildId, userId);
      await interaction.update({ content: removed ? "Removed the reaction perk for " + member.toString() + "." : member.toString() + " did not have a personal reaction perk.", components: [] });
      return true;
    }
    const customEmojis = [...(await interaction.guild.emojis.fetch().catch(() => new Map())).values()].filter((emoji) => emoji.available).sort((a,b) => (a.name||"").localeCompare(b.name||""));
    await interaction.update({ content: "Choose an emoji for " + member.toString() + ". You can also paste any Unicode or shared custom emoji.", components: emojiPickerRows(interaction.guild, userId, customEmojis.slice(0,25)).map((row) => {
      const json = row.toJSON();
      for (const component of json.components || []) {
        if (component.custom_id) component.custom_id = component.custom_id.replace("|reaction-", "|reaction-user-");
      }
      return json;
    }) });
    return true;
  }

  if (action === "reaction-role") {
    const mode = extra;
    const roleId = interaction.values?.[0];
    if (!["add", "remove"].includes(mode) || !ROLE_ID_PATTERN.test(roleId || "")) {
      await interaction.update({ content: "That role selection was invalid. Please try again.", components: [] });
      return true;
    }
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.id === interaction.guild.id || role.managed) {
      await interaction.update({ content: "Choose a regular server role that Avero can manage.", components: [] });
      return true;
    }
    if (mode === "remove") {
      const removed = await removeAutoReactionRolePerk(prisma, interaction.guildId, roleId);
      await interaction.update({
        content: removed ? "Removed the reaction perk for " + role.toString() + "." : role.toString() + " did not have a reaction perk.",
        components: []
      });
      return true;
    }

    const customEmojis = [...(await interaction.guild.emojis.fetch().catch(() => new Map())).values()]
      .filter((emoji) => emoji.available)
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    const visibleCustomCount = Math.min(customEmojis.length, 25);
    await interaction.update({
      content: "Choose a quick emoji below, or select **Paste any emoji** to enter any Unicode emoji or paste a custom emoji from any server Avero shares (including animated emojis)." +
        (customEmojis.length > 25 ? "\nThe custom emoji menu shows the first 25; paste any other server emoji using its copied emoji text." : "") +
        (customEmojis.length === 0 ? "\nThis server has no available custom emojis; you can still paste Unicode or a custom emoji from another server Avero shares." : ""),
      components: emojiPickerRows(interaction.guild, roleId, customEmojis.slice(0, visibleCustomCount))
    });
    return true;
  }

  if (action === "reaction-user-unicode" || action === "reaction-user-custom") {
    const userId = extra;
    const member = await interaction.guild.members.fetch(userId).catch(() => null);
    if (!member) {
      await interaction.update({ content: "That member is no longer available.", components: [] });
      return true;
    }
    let emoji;
    if (action === "reaction-user-unicode") {
      const selected = interaction.values?.[0];
      if (!UNICODE_REACTION_CHOICES.some(([value]) => value === selected)) {
        await interaction.update({ content: "Invalid emoji selection.", components: [] });
        return true;
      }
      emoji = selected;
    } else {
      const selected = await interaction.guild.emojis.fetch(interaction.values?.[0]).catch(() => null);
      if (!selected?.available) {
        await interaction.update({ content: "That custom emoji is no longer available.", components: [] });
        return true;
      }
      emoji = selected.toString();
    }
    await upsertAutoReactionUserPerk(prisma, interaction.guildId, userId, emoji);
    await interaction.update({ content: "Saved personal reaction perk: " + member.toString() + " → " + emoji + ".", components: [] });
    return true;
  }

  if (action === "reaction-unicode" || action === "reaction-custom") {
    const roleId = extra;
    if (!ROLE_ID_PATTERN.test(roleId || "")) {
      await interaction.update({ content: "That role selection was invalid.", components: [] });
      return true;
    }
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.managed || role.id === interaction.guild.id) {
      await interaction.update({ content: "That role is no longer available. Please start again.", components: [] });
      return true;
    }

    let emoji;
    if (action === "reaction-unicode") {
      const selected = interaction.values?.[0];
      if (!UNICODE_REACTION_CHOICES.some(([value]) => value === selected)) {
        await interaction.update({ content: "That Unicode emoji choice was invalid.", components: [] });
        return true;
      }
      emoji = selected;
    } else {
      const emojiId = interaction.values?.[0];
      const customEmoji = await interaction.guild.emojis.fetch(emojiId).catch(() => null);
      if (!customEmoji || !customEmoji.available) {
        await interaction.update({ content: "That custom emoji is no longer available in this server. Please choose another.", components: [] });
        return true;
      }
      emoji = customEmoji.toString();
    }

    await upsertAutoReactionRolePerk(prisma, interaction.guildId, roleId, emoji);
    await interaction.update({
      content: "Saved reaction perk: " + role.toString() + " → " + emoji + "\nAvero will add this reaction when a member with that role mentions another user.",
      components: []
    });
    return true;
  }

  await interaction.reply({ content: "That /config selection is no longer available. Reopen the relevant settings section and try again.", flags: MessageFlags.Ephemeral });
  return true;
}

  const required = [
    ["View Channel", PermissionFlagsBits.ViewChannel],
    ["Send Messages", PermissionFlagsBits.SendMessages],
    ["Embed Links", PermissionFlagsBits.EmbedLinks]
  ];
  const permissions = channel?.permissionsFor?.(botMember);
  const missing = permissions
    ? required.filter(([, flag]) => !permissions.has(flag)).map(([name]) => name)
    : required.map(([name]) => name);
  if (!missing.length) return null;
  const channelLabel = channel?.name ? "#" + channel.name : "the selected channel";
  return "Avero is missing " + missing.join(", ") + " in " + channelLabel +
    ". Check this channel's permission overrides for Avero (SYSTEM III), not just the role's server-wide permissions.";
}

export async function finishCreatorBoostSelection(interaction, response, confirmation) {
  // Creator Boost settings are already Components V2. Never edit the source
  // message with legacy content/components; acknowledge it and send new
  // ephemeral follow-ups instead.
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferUpdate();
  }
  await interaction.followUp({
    content: confirmation,
    flags: MessageFlags.Ephemeral
  });
  await interaction.followUp({
    ...response,
    flags: (response.flags ?? 0) | MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
  });
}

export function buildConfigPanel(settings, guildName) {
  const themeLabel = THEME_LABELS[settings.profileTheme] || "Mono";
  const profileName = settings.profileName || "Avero";
  const profileBio = settings.profileBio || "No bio set.";
  const themeButtons = GUILD_PROFILE_THEMES.map((name) => ({
    customId: "avero-config|theme|" + name,
    label: (settings.profileTheme === name ? "✓ " : "") + THEME_LABELS[name],
    style: ButtonStyle.Secondary
  }));
  const roleBonusCount = Array.isArray(settings.roleBonusRules) ? settings.roleBonusRules.length : 0;
  return gamePayload(createGamePanel({
    title: getServerEmoji("admin", "⚙️") + " Avero control center",
    eyebrow: "SERVER SETTINGS",
    description: "**" + guildName + "**\nManage Avero with clear sections. Every setting here applies only to this server.",
    sections: [
      "**SYSTEM STATUS**\nGames: " + (settings.gamesEnabled ? "On" : "Paused") + " · Currency: " + (settings.currencyEnabled ? "On" : "Paused"),
      "**DAILY ECONOMY**\nDaily base: " + settings.dailyReward.toLocaleString("en-US") + " coins · Work range: " + settings.workMinReward.toLocaleString("en-US") + "–" + settings.workMaxReward.toLocaleString("en-US") + " coins",
      "**ROLE REWARD BONUSES & VOTE LIMITS**\n" + roleBonusCount + " custom reward and vote rule" + (roleBonusCount === 1 ? "" : "s") + " configured. Set daily rewards and higher reputation limits for roles or individual users.",
      "**ROLES & PERMISSIONS**\n" + (Array.isArray(settings.commandRolePermissions) ? settings.commandRolePermissions.length : 0) + " role access rule(s). Choose which Avero commands each server role can use.",
      "**CREATOR BOOST**\n" + (settings.creatorBoostSettings?.enabled === false ? "Paused" : "Enabled") + " · " + (settings.creatorBoostSettings?.reviewerRoleIds?.length ?? 0) + " reviewer role(s)",
      "**SERVER IDENTITY & APPEARANCE**\nName: " + profileName + " · Theme: **" + themeLabel + "**\n" + profileBio
    ],
    sectionButtons: [
      [
        { customId: "avero-config|toggle-games", label: settings.gamesEnabled ? "Pause games" : "Enable games" },
        { customId: "avero-config|toggle-currency", label: settings.currencyEnabled ? "Pause currency" : "Enable currency" }
      ],
      [{ customId: "avero-config|games", label: "Edit reward amounts" }],
      [
        { customId: "avero-config|role-bonuses", label: "Configure role bonuses" },
        { customId: "avero-config|live-boards", label: "Live leaderboards" },
        { customId: "avero-config|reaction-perks", label: "Reaction perks" }
      ],
      themeButtons
    ],
    buttons: [
      { customId: "avero-config|permissions-open", label: "Roles & permissions", style: ButtonStyle.Secondary },
      { customId: "avero-config|creator-boost", label: "Creator Boost settings", style: ButtonStyle.Secondary },
      { customId: "avero-config|profile", label: "Edit server identity" },
      { customId: "avero-config|diagnostics", label: "Diagnostics" }
    ],
    footer: "ADMIN OR ASSIGNED /CONFIG STAFF • SAFE, SERVER-SCOPED CONTROLS",
    separators: true
  }));
}
async function loadUploadedAvatar(attachment) {
  if (!attachment) return null;
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) throw new Error("Upload the image directly in Discord.");
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(attachment.contentType || "")) throw new Error("Profile artwork must be PNG, JPG, WEBP or GIF.");
  if (attachment.size > 8 * 1024 * 1024) throw new Error("Profile artwork must be under 8 MB.");
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Discord could not load that upload. Please try again.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) throw new Error("Profile artwork must be under 8 MB.");
  return buffer;
}
export async function buildDiagnosticsPanel(prisma, guildId, guildName) {
  const count = async (model, where) => typeof model?.count === "function" ? model.count({ where }) : null;
  const activeRules = await count(prisma.autoResponseRule, { guildId, enabled: true });
  const display = (value) => value === null ? "Unavailable" : value.toLocaleString("en-US");
  return gamePayload(createGamePanel({
    title: getServerEmoji("diagnostics", "🧪") + " Avero diagnostics",
    eyebrow: "AVERO / CONTROL CENTER",
    description: "Operational snapshot for **" + guildName + "**. Counts are server-scoped and do not expose member message content.",
    sections: [
      "**AUTOMATION**\nEnabled autoresponder rules · " + display(activeRules)
    ],
    buttons: [{ customId: "avero-config|diagnostics-back", label: "Back to config", style: ButtonStyle.Secondary }],
    footer: "ADMIN OR ASSIGNED /CONFIG STAFF • INTERNAL SERVER HEALTH",
    separators: true
  }));
}

export const configCommand = Object.freeze({
  data: Object.freeze({
    name: "config",
    description: "Open Manage Avero for this server.",
    options: [{ type: 11, name: "profile_image", description: "Optional image upload for Avero's server-specific avatar.", required: false }]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Config command requires a database client.");
    if (!await canManage(interaction, prisma)) {
      await interaction.reply({ content: "You need Administrator or a staff role granted /config access in Roles & Permissions.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    const uploaded = interaction.options.getAttachment("profile_image");
    if (uploaded) {
      const avatar = await loadUploadedAvatar(uploaded);
      await interaction.guild.members.editMe({ avatar });
    }
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    if (uploaded) await interaction.followUp({ content: "✓ Uploaded artwork applied to Avero's avatar in this server only.", flags: MessageFlags.Ephemeral });
  }
});
export async function handleConfigButton(interaction, prisma) {
  if (!interaction.customId?.startsWith("avero-config|")) return false;
  if (!interaction.guildId || !await canManage(interaction, prisma)) {
    await interaction.reply({ content: "You need Administrator or a staff role granted /config access in Roles & Permissions.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const parts = interaction.customId.split("|");
  const action = parts[1];
  const value = parts[2];
  if (action?.startsWith("permissions-")) return handleCommandPermissionsButton(interaction, prisma);
  if (action === "creator-boost") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildCreatorBoostConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "creator-boost-toggle") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const current = settings.creatorBoostSettings ?? {};
    await updateGuildSettings(prisma, interaction.guildId, { creatorBoostSettings: { ...current, enabled: current.enabled === false } });
    const next = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildCreatorBoostConfigPanel(next, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "creator-boost-reviewers") {
    await interaction.reply({ content: "Choose all roles that may approve or reject applications. If no roles are selected, Manage Server is required.", components: [new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-reviewers").setPlaceholder("Choose reviewer roles").setMinValues(0).setMaxValues(25))], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-application-channel" || action === "creator-boost-showcase-channel") {
    const key = action.endsWith("application-channel") ? "applicationChannelId" : "showcaseChannelId";
    await interaction.reply({ content: "Choose the " + (key === "applicationChannelId" ? "private staff application" : "creator showcase") + " channel.", components: [new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-channel|" + key).setPlaceholder("Choose a text channel").setMinValues(1).setMaxValues(1).setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement]))], flags: MessageFlags.Ephemeral });
    return true;
  }

  if (action === "creator-boost-overview") {
    await interaction.deferUpdate();
    await interaction.editReply(await creatorBoostStaffOverview(prisma, interaction.guildId));
    return true;
  }
  if (action === "creator-boost-milestones") {
    await interaction.deferUpdate();
    await interaction.editReply(await creatorBoostMilestonesPanel(prisma, interaction.guildId));
    return true;
  }
  if (action === "creator-boost-milestone-add") {
    const modal = new ModalBuilder().setCustomId("avero-config-modal|creator-boost-milestone").setTitle("Add / edit milestone");
    modal.addComponents(
      textInput("key", "Key (e.g. first-10-videos)", "", { required: true, maxLength: 40 }),
      textInput("name", "Milestone name", "", { required: true, maxLength: 80 }),
      textInput("metric", "Metric: videos or invites", "videos", { required: true, maxLength: 10 }),
      textInput("threshold", "Required count (1–1000000)", "10", { required: true, maxLength: 7 }),
      textInput("coins", "Coin reward (0–100000)", "0", { required: true, maxLength: 6 })
    );
    await interaction.showModal(modal);
    return true;
  }
  if (action === "creator-boost-milestone-role") {
    const milestones = await listCreatorRewardMilestones(prisma, interaction.guildId);
    if (!milestones.length) {
      await interaction.reply({ content: "Create a milestone first.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const menu = new StringSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-role-milestone")
      .setPlaceholder("Choose a milestone").addOptions(milestones.slice(0, 25).map((m) => ({ label: m.name.slice(0, 100), value: m.key })));
    await interaction.reply({ content: "Choose the milestone that should grant a role.", components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-revoke") {
    await interaction.reply({ content: "Choose the member whose Creator Boost reward should be revoked.", components: [userSelectRow("avero-config-select|creator-boost-revoke-user", "Choose a server member")], flags: MessageFlags.Ephemeral });
    return true;
  }

  if (action === "creator-boost-role-clear") {
    const key = value;
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) { await interaction.reply({ content: "That milestone is no longer available.", flags: MessageFlags.Ephemeral }); return true; }
    await saveCreatorRewardMilestone(prisma, interaction.guildId, {
      key, name: item.name, metric: item.metric, threshold: item.threshold,
      roleId: null, coins: item.coins, enabled: item.enabled
    });
    await interaction.reply({ content: "Removed the role reward from **" + item.name + "**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-milestone-toggle") {
    const key = value;
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) {
      await interaction.reply({ content: "That milestone is no longer available.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await saveCreatorRewardMilestone(prisma, interaction.guildId, {
      key, name: item.name, metric: item.metric, threshold: item.threshold,
      roleId: item.roleId, coins: item.coins, enabled: !item.enabled
    });
    await interaction.deferUpdate();
    await interaction.editReply(await creatorBoostMilestonesPanel(prisma, interaction.guildId));
    return true;
  }
  if (action === "creator-boost-back") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "live-boards" || action === "live-back") {
    await interaction.deferUpdate();
    if (action === "live-back") { const settings = await getGuildSettings(prisma, interaction.guildId); await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server")); }
    else await interaction.editReply(await buildLiveLeaderboardPanel(prisma, interaction.guildId));
    return true;
  }
  if (action === "live-channel") {
    const key = value;
    if (!["daily", "weekly"].includes(key)) { await interaction.reply({ content: "Invalid leaderboard selection.", flags: MessageFlags.Ephemeral }); return true; }
    await interaction.reply({ content: "Select the text channel where Avero should maintain the " + key + " combined voice + chat leaderboard.", components: [liveBoardChannelSelectRow("avero-config-select|live-channel|" + key, "Choose leaderboard channel")], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "live-rewards" || action === "live-reward-boards") {
    await interaction.deferUpdate();
    await interaction.editReply(liveRewardBoardPicker());
    return true;
  }
  if (action === "live-reward-position" || action === "live-reward-role" || action === "live-reward-item") {
    const [, , periodType, metric, position] = parts;
    await interaction.deferUpdate();
    const panel = action === "live-reward-role"
      ? await liveRewardRolePicker(prisma, interaction.guildId, periodType, metric, Number(position))
      : action === "live-reward-item"
        ? await liveRewardItemPicker(prisma, interaction.guildId, periodType, metric, Number(position))
        : await liveRewardPositionPanel(prisma, interaction.guildId, periodType, metric, Number(position));
    await interaction.editReply(panel);
    return true;
  }
  if (action === "live-reward-currency") {
    const [, , periodType, metric, position] = parts;
    const setting = await getLiveBoardSetting(prisma, interaction.guildId);
    const rule = liveRewardRule(Array.isArray(setting.rewardRules) ? setting.rewardRules : [], periodType, metric, Number(position));
    const modal = new ModalBuilder().setCustomId("avero-config-modal|live-reward-currency|" + periodType + "|" + metric + "|" + position).setTitle("Currency · Place #" + position);
    modal.addComponents(
      textInput("coins", "Coins to award (0–1000000)", rule.coins ?? 0, { required: true, maxLength: 10 }),
      textInput("gems", "Gems to award (0–1000000)", rule.gems ?? 0, { required: true, maxLength: 10 })
    );
    await interaction.showModal(modal);
    return true;
  }
  if (action === "live-reward-clear") {
    const [, , periodType, metric, position] = parts;
    await interaction.deferUpdate();
    const setting = await getLiveBoardSetting(prisma, interaction.guildId);
    const rules = (Array.isArray(setting.rewardRules) ? setting.rewardRules : []).filter((rule) =>
      !(rule.periodType === periodType && rule.metric === metric && rule.position === Number(position)));
    await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { rewardRules: rules } });
    await interaction.editReply(await liveRewardPositionPanel(prisma, interaction.guildId, periodType, metric, Number(position)));
    return true;
  }
  if (action === "role-bonuses") {
    await interaction.deferUpdate();
    await interaction.editReply(await buildRoleBonusesPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "bonus-add" || action === "bonus-remove") {
    await interaction.reply({
      content: action === "bonus-remove" ? "Choose the role rule to remove." : "Choose a regular server role to configure its daily rewards and/or reputation vote limit.",
      components: [roleSelectRow("avero-config-select|bonus-role|" + (action === "bonus-remove" ? "remove" : "edit"), "Select a server role")],
      flags: MessageFlags.Ephemeral
    });
    return true;
  }
  if (action === "bonus-user-add" || action === "bonus-user-remove") {
    await interaction.reply({
      content: action === "bonus-user-remove" ? "Choose the member whose personal vote limit should be removed." : "Choose a member and set their personal reputation votes per day (3–50).",
      components: [userSelectRow("avero-config-select|bonus-user|" + (action === "bonus-user-remove" ? "remove" : "edit"), "Select a server member")],
      flags: MessageFlags.Ephemeral
    });
    return true;
  }
  if (action === "bonus-back") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "diagnostics") {
    await interaction.deferUpdate();
    await interaction.editReply(await buildDiagnosticsPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "diagnostics-back") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "theme") {
    if (!GUILD_PROFILE_THEMES.includes(value)) {
      await interaction.reply({ content: "That profile theme is unavailable.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.deferUpdate();
    await updateGuildSettings(prisma, interaction.guildId, { profileTheme: value });
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "toggle-games" || action === "toggle-currency") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const field = action === "toggle-games" ? "gamesEnabled" : "currencyEnabled";
    await updateGuildSettings(prisma, interaction.guildId, { [field]: !settings[field] });
    const next = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(next, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "reaction-perks") {
    // Acknowledge the component before database reads; otherwise a slow DB can
    // exceed Discord's 3-second interaction response deadline.
    await interaction.deferUpdate();
    const panel = await buildReactionPerksPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server");
    await interaction.editReply(panel);
    return true;
  }
  if (action === "reaction-ignore" || action === "reaction-allow") {
    const mode = action === "reaction-ignore" ? "ignore" : "allow";
    await interaction.reply({
      content: mode === "ignore"
        ? "Select up to 25 text channels where reaction perks should be disabled."
        : "Select up to 25 ignored channels to allow reactions in again.",
      components: [channelSelectRow("avero-config-select|reaction-" + mode + "-channels", "Choose text channels")],
      flags: MessageFlags.Ephemeral
    });
    return true;
  }
  if (action === "reaction-toggle") {
    await interaction.deferUpdate();
    const settings = await getAutoReactionSettings(prisma, interaction.guildId);
    await updateAutoReactionSettings(prisma, interaction.guildId, { enabled: !settings.enabled });
    await interaction.editReply(await buildReactionPerksPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (action === "reaction-add-user" || action === "reaction-remove-user") {
    await showReactionUserPicker(interaction, action === "reaction-remove-user" ? "remove" : "add");
    return true;
  }
  if (action === "reaction-add" || action === "reaction-remove") {
    await showReactionRolePicker(interaction, action === "reaction-remove" ? "remove" : "add");
    return true;
  }
  if (action === "reaction-back") {
    await interaction.deferUpdate();
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await interaction.editReply(buildConfigPanel(settings, interaction.guild?.name ?? "this server"));
    return true;
  }
  if (!["games", "roles", "profile"].includes(action)) {
    await interaction.reply({ content: "That settings page is no longer available.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const settings = await getGuildSettings(prisma, interaction.guildId);
  await interaction.showModal(configModal(action, settings));
  return true;
}
export async function handleConfigModal(interaction, prisma) {
  if (!interaction.customId?.startsWith("avero-config-modal|")) return false;
  if (!interaction.guildId || !await canManage(interaction, prisma)) {
    await interaction.reply({ content: "You need Administrator or a staff role granted /config access in Roles & Permissions.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const [, kind, modalRoleId] = interaction.customId.split("|");

  if (kind === "creator-boost-milestone") {
    const key = interaction.fields.getTextInputValue("key").trim().toLowerCase();
    const name = interaction.fields.getTextInputValue("name").trim();
    const metric = interaction.fields.getTextInputValue("metric").trim().toLowerCase();
    const thresholdRaw = interaction.fields.getTextInputValue("threshold").trim();
    const coinsRaw = interaction.fields.getTextInputValue("coins").trim();
    const threshold = Number(thresholdRaw), coins = Number(coinsRaw);
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(key)) throw new Error("Use a 2–40 character key with letters, numbers, dashes or underscores.");
    if (!name || name.length > 80) throw new Error("Enter a milestone name (max 80 characters).");
    if (!["videos", "invites"].includes(metric)) throw new Error("Metric must be videos or invites.");
    if (!/^\d+$/.test(thresholdRaw) || !Number.isSafeInteger(threshold) || threshold < 1 || threshold > 1000000) throw new Error("Threshold must be 1–1,000,000.");
    if (!/^\d+$/.test(coinsRaw) || !Number.isSafeInteger(coins) || coins < 0 || coins > 100000) throw new Error("Coins must be 0–100,000.");
    const existing = await prisma.creatorRewardMilestone.findUnique({ where: { guildId_key: { guildId: interaction.guildId, key } } });
    const saved = await saveCreatorRewardMilestone(prisma, interaction.guildId, {
      key, name, metric, threshold, roleId: existing?.roleId ?? null, coins,
      enabled: existing?.enabled ?? true
    });
    await interaction.reply({ content: "Saved **" + saved.name + "**. Use **Set milestone role** in Config → Creator Boost to add a role reward.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "live-reward-currency") {
    const [, , periodType, metric, positionRaw] = interaction.customId.split("|");
    const position = Number(positionRaw);
    if (!["daily", "weekly"].includes(periodType) || !["voice", "chat"].includes(metric) || !Number.isInteger(position) || position < 1 || position > 10) throw new Error("That placement selection expired. Reopen the reward editor.");
    const parseAmount = (field, label) => {
      const raw = interaction.fields.getTextInputValue(field).trim(), value = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 0 || value > 1000000) throw new Error(label + " must be a whole number from 0 to 1,000,000.");
      return value;
    };
    const coins = parseAmount("coins", "Coins"), gems = parseAmount("gems", "Gems");
    const setting = await getLiveBoardSetting(prisma, interaction.guildId);
    const rules = Array.isArray(setting.rewardRules) ? setting.rewardRules : [];
    const existing = liveRewardRule(rules, periodType, metric, position);
    const next = rules.filter((rule) => !(rule.periodType === periodType && rule.metric === metric && rule.position === position));
    if (existing.roleId || existing.itemId || coins || gems) next.push({ ...existing, periodType, metric, position, coins, gems });
    await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { rewardRules: next } });
    await interaction.reply({ content: "Saved currency rewards for " + periodType + " " + metric + " place #" + position + ": **" + coins.toLocaleString("en-US") + " coins** and **" + gems.toLocaleString("en-US") + " gems**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "role-bonus" || kind === "user-vote-limit") {
    const targetId = modalRoleId;
    if (!ROLE_ID_PATTERN.test(targetId || "")) throw new Error("That role or member selection expired. Please choose it again.");
    const isUser = kind === "user-vote-limit";
    const target = isUser
      ? await interaction.guild.members.fetch(targetId).catch(() => null)
      : await interaction.guild.roles.fetch(targetId).catch(() => null);
    if (!target || (!isUser && (target.id === interaction.guild.id || target.managed))) {
      throw new Error(isUser ? "Choose a current server member." : "Choose a regular server role that Avero can recognize.");
    }
    const parseInteger = (field, min, max, label) => {
      const raw = interaction.fields.getTextInputValue(field).trim();
      const value = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new Error(label + " must be a whole number from " + min + " to " + max + ".");
      }
      return value;
    };
    const voteLimit = parseInteger("voteLimit", 3, 50, "Reputation votes per day");
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const key = isUser ? "userId" : "roleId";
    const rules = (Array.isArray(settings.roleBonusRules) ? settings.roleBonusRules : [])
      .filter((rule) => rule[key] !== targetId);
    if (isUser) {
      rules.push({ userId: targetId, coins: 0, gems: 0, voteLimit });
      await updateGuildSettings(prisma, interaction.guildId, { roleBonusRules: rules });
      await interaction.reply({ content: "Saved a personal reputation allowance of **" + voteLimit + " votes per UTC day** for " + target.toString() + ".", flags: MessageFlags.Ephemeral });
      return true;
    }
    const coins = parseInteger("bonusCoins", 0, 100000, "Daily bonus coins");
    const gems = parseInteger("bonusGems", 0, 100000, "Daily bonus gems");
    if (coins === 0 && gems === 0 && voteLimit === 3) throw new Error("Set a coin bonus, a gem bonus, or a reputation vote limit higher than 3.");
    rules.push({ roleId: targetId, coins, gems, ...(voteLimit > 3 ? { voteLimit } : {}) });
    await updateGuildSettings(prisma, interaction.guildId, { roleBonusRules: rules });
    await interaction.reply({ content: "Saved rule for " + target.toString() + ": **" + coins.toLocaleString("en-US") + " coins**, **" + gems.toLocaleString("en-US") + " gems**, and **" + voteLimit + " reputation votes per UTC day**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "reaction-emoji") {
    const parts = interaction.customId.split("|");
    const isUser = parts[3] === "user";
    const targetId = isUser ? parts[4] : modalRoleId;
    if (!ROLE_ID_PATTERN.test(targetId || "")) throw new Error("That target selection expired. Please start again.");
    const role = isUser ? null : await interaction.guild.roles.fetch(targetId).catch(() => null);
    const member = isUser ? await interaction.guild.members.fetch(targetId).catch(() => null) : null;
    if (isUser ? !member : (!role || role.id === interaction.guild.id || role.managed)) throw new Error("That target is no longer available. Please start again.");
    const parsed = normalizeReactionEmoji(interaction.fields.getTextInputValue("reactionEmoji"));
    let emoji = parsed.value;
    if (parsed.kind === "custom") {
      const customEmoji = resolveSharedCustomEmoji(interaction.client, parsed.id);
      if (!customEmoji || !customEmoji.available) throw new TypeError("Avero couldn't find that custom emoji in any server it shares. Paste its full Discord emoji markup and make sure its server is available to Avero.");
      emoji = customEmoji.toString();
    }
    if (isUser) await upsertAutoReactionUserPerk(prisma, interaction.guildId, targetId, emoji);
    else await upsertAutoReactionRolePerk(prisma, interaction.guildId, targetId, emoji);
    await interaction.reply({ content: "Saved reaction perk: " + (isUser ? member.toString() : role.toString()) + " → " + emoji + ". Avero accepts one Unicode or shared custom emoji.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "reaction-add") {
    const roleId = interaction.fields.getTextInputValue("reactionRoleId").trim();
    if (!ROLE_ID_PATTERN.test(roleId)) throw new Error("Enter a valid Discord role ID.");
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role) throw new Error("I couldn't find that role in this server.");
    const parsed = normalizeReactionEmoji(interaction.fields.getTextInputValue("reactionEmoji"));
    let emoji = parsed.value;
    if (parsed.kind === "custom") {
      const customEmoji = resolveSharedCustomEmoji(interaction.client, parsed.id);
      if (!customEmoji || !customEmoji.available) {
        throw new TypeError("Avero couldn't find that custom emoji in any server it shares. Paste its full Discord emoji markup and make sure its server is available to Avero.");
      }
      emoji = customEmoji.toString();
    }
    await upsertAutoReactionRolePerk(prisma, interaction.guildId, roleId, emoji);
    await interaction.reply({ content: "Reaction perk saved for " + role.toString() + " → " + emoji + ". It triggers only when this member mentions another user.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "reaction-remove") {
    const roleId = interaction.fields.getTextInputValue("reactionRoleId").trim();
    if (!ROLE_ID_PATTERN.test(roleId)) throw new Error("Enter a valid Discord role ID.");
    const removed = await removeAutoReactionRolePerk(prisma, interaction.guildId, roleId);
    await interaction.reply({ content: removed ? "Reaction perk removed." : "That role had no reaction perk.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "games") {
    const parseAmount = (id) => {
      const value = Number(interaction.fields.getTextInputValue(id).trim());
      if (!Number.isSafeInteger(value) || value < 1 || value > 100000) throw new Error(id + " must be between 1 and 100000.");
      return value;
    };
    await updateGuildSettings(prisma, interaction.guildId, {
      dailyReward: parseAmount("dailyReward"),
      workMinReward: parseAmount("workMinReward"),
      workMaxReward: parseAmount("workMaxReward")
    });
    await interaction.reply({ content: "Reward settings saved. You can pause games or currency from the dashboard.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "roles") {
    const values = {};
    for (const field of ["boosterRoleId", "funderRoleId", "voterRoleId"]) {
      const id = interaction.fields.getTextInputValue(field).trim();
      if (id && !ROLE_ID_PATTERN.test(id)) throw new Error(field + " must be a valid role ID.");
      if (id && !await interaction.guild.roles.fetch(id).catch(() => null)) throw new Error("I couldn't find role " + id + " in this server.");
      values[field] = id || null;
    }
    await updateGuildSettings(prisma, interaction.guildId, values);
    await interaction.reply({ content: "Role perks saved.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (kind === "profile") {
    const profileName = interaction.fields.getTextInputValue("profileName").trim();
    const profileBio = interaction.fields.getTextInputValue("profileBio").trim();
    if (profileName.length > 32 || profileBio.length > 190) throw new Error("Profile name or bio is too long.");
    await updateGuildSettings(prisma, interaction.guildId, {
      profileName: profileName || null,
      profileBio: profileBio || null
    });
    if (profileName) await interaction.guild.members.editMe({ nick: profileName });
    await interaction.reply({ content: "Server profile updated. This only changes Avero in this server.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await interaction.reply({ content: "That settings page is no longer available.", flags: MessageFlags.Ephemeral });
  return true;
}
export const AVERO_SUPPORT_URL = SUPPORT_URL;


export async function handleConfigSelect(interaction, prisma) {
  if (!interaction.customId?.startsWith("avero-config-select|")) return false;
  if (!interaction.guildId || !await canManage(interaction, prisma)) {
    await interaction.reply({ content: "You need Administrator or a staff role granted /config access in Roles & Permissions.", flags: MessageFlags.Ephemeral });
    return true;
  }

  const parts = interaction.customId.split("|");
  const [, action, extra, metric, positionRaw] = parts;
  if (action?.startsWith("permissions-")) return handleCommandPermissionsSelect(interaction, prisma);

  if (action === "creator-boost-milestone") {
    const key = interaction.values?.[0];
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) { await interaction.reply({ content: "That milestone is no longer available.", flags: MessageFlags.Ephemeral }); return true; }
    await interaction.reply({
      content: "**" + item.name + "** · " + item.threshold + " " + item.metric + "\nStatus: " + (item.enabled ? "Enabled" : "Paused") + ".",
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("avero-config|creator-boost-milestone-toggle|" + key).setLabel(item.enabled ? "Pause milestone" : "Enable milestone").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("avero-config|creator-boost-role-clear|" + key).setLabel("Remove role reward").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("avero-config|creator-boost-milestones").setLabel("Back to milestones")
      )],
      flags: MessageFlags.Ephemeral
    });
    return true;
  }
  if (action === "creator-boost-role-milestone") {
    const key = interaction.values?.[0];
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) { await interaction.reply({ content: "That milestone is no longer available.", flags: MessageFlags.Ephemeral }); return true; }
    await interaction.reply({ content: "Choose the role to grant for **" + item.name + "**.", components: [roleSelectRow("avero-config-select|creator-boost-role|" + key, "Choose reward role")], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-role") {
    const key = extra, roleId = interaction.values?.[0];
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe().catch(() => null);
    if (!role || role.managed || role.id === interaction.guildId || !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) throw new Error("Avero cannot grant that role. Check Manage Roles and role order.");
    const item = (await listCreatorRewardMilestones(prisma, interaction.guildId)).find((m) => m.key === key);
    if (!item) throw new Error("That milestone is no longer available.");
    await saveCreatorRewardMilestone(prisma, interaction.guildId, {
      key, name: item.name, metric: item.metric, threshold: item.threshold,
      roleId: role.id, coins: item.coins, enabled: item.enabled
    });
    await interaction.reply({ content: "Saved " + role.toString() + " as the reward role for **" + item.name + "**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-revoke-user") {
    const userId = selectedConfigUserId(interaction);
    const milestones = await listCreatorRewardMilestones(prisma, interaction.guildId);
    if (!milestones.length) { await interaction.reply({ content: "No milestones are configured.", flags: MessageFlags.Ephemeral }); return true; }
    const menu = new StringSelectMenuBuilder().setCustomId("avero-config-select|creator-boost-revoke-milestone|" + userId)
      .setPlaceholder("Choose the reward to revoke").addOptions(milestones.slice(0, 25).map((m) => ({ label: m.name.slice(0, 100), value: m.key })));
    await interaction.reply({ content: "Choose which milestone reward to revoke from <@" + userId + ">.", components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-revoke-milestone") {
    const userId = extra, key = interaction.values?.[0];
    const result = await revokeCreatorMilestone(prisma, { guildId: interaction.guildId, userId, milestoneKey: key, reviewerId: interaction.user.id });
    if (!result.revoked) {
      const message = result.reason === "missing_milestone" ? "That milestone does not exist." : result.reason === "missing_grant" ? "That member has not earned this reward." : "That reward was already revoked.";
      await interaction.reply({ content: message, flags: MessageFlags.Ephemeral }); return true;
    }
    await processCreatorMilestoneRewards(interaction.guild, prisma, userId);
    await interaction.reply({ content: "Reward revoked from <@" + userId + ">. " + result.coinsReversed + " unspent coins reversed." + (result.coinsNotRecovered ? " " + result.coinsNotRecovered + " spent coins could not be recovered." : ""), flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "creator-boost-reviewers" || action === "creator-boost-channel") {
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const current = settings.creatorBoostSettings ?? { enabled: true, reviewerRoleIds: [] };
    if (action === "creator-boost-reviewers") {
      const roleIds = interaction.values ?? [];
      for (const roleId of roleIds) {
        const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
        if (!role || role.managed || role.id === interaction.guildId) throw new Error("Choose regular roles from this server.");
      }
      await updateGuildSettings(prisma, interaction.guildId, { creatorBoostSettings: { ...current, reviewerRoleIds: roleIds } });
    } else {
      const key = extra, channelId = interaction.values?.[0];
      if (!["applicationChannelId", "showcaseChannelId"].includes(key)) throw new Error("That channel selection expired.");
      const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased?.() || !channel.messages) throw new Error("Choose a standard text or announcement channel.");
      if (key === "applicationChannelId" && interaction.guild.roles.everyone.permissionsIn(channel).has(PermissionFlagsBits.ViewChannel)) throw new Error("The application channel must be private.");
      const botMember = await interaction.guild.members.fetchMe();
      const permissionError = getCreatorBoostChannelPermissionError(channel, botMember);
      if (permissionError) throw new Error(permissionError);
      await updateGuildSettings(prisma, interaction.guildId, { creatorBoostSettings: { ...current, [key]: channel.id } });
    }
    const next = await getGuildSettings(prisma, interaction.guildId);
    const response = buildCreatorBoostConfigPanel(next, interaction.guild?.name ?? "this server");
    const confirmation = action === "creator-boost-reviewers"
      ? "Creator Boost reviewer roles saved."
      : "Creator Boost channel saved.";
    await finishCreatorBoostSelection(interaction, response, confirmation);
    return true;
  }
  if (action === "live-reward-board") {
    const periodType = interaction.values?.[0];
    if (!["daily", "weekly"].includes(periodType)) {
      await interaction.reply({ content: "Choose one of the two live boards.", flags: MessageFlags.Ephemeral }); return true;
    }
    await interaction.update(liveRewardMetricPicker(periodType)); return true;
  }
  if (action === "live-reward-metric") {
    const periodType = extra;
    const selectedMetric = interaction.values?.[0];
    if (!["daily", "weekly"].includes(periodType) || !["voice", "chat"].includes(selectedMetric)) {
      await interaction.reply({ content: "Choose a valid board section.", flags: MessageFlags.Ephemeral }); return true;
    }
    await interaction.update(await liveRewardPositionPanel(prisma, interaction.guildId, periodType, selectedMetric, 1)); return true;
  }
  if (action === "live-reward-position") {
    const position = Number(interaction.values?.[0]);
    if (!["daily", "weekly"].includes(extra) || !["voice", "chat"].includes(metric) || !Number.isInteger(position) || position < 1 || position > 10) {
      await interaction.reply({ content: "Choose a valid placement.", flags: MessageFlags.Ephemeral }); return true;
    }
    await interaction.update(await liveRewardPositionPanel(prisma, interaction.guildId, extra, metric, position)); return true;
  }
  if (action === "live-reward-role" || action === "live-reward-item") {
    const periodType = extra, selectedMetric = metric, position = Number(positionRaw), selectedId = interaction.values?.[0];
    if (!["daily", "weekly"].includes(periodType) || !["voice", "chat"].includes(selectedMetric) || !Number.isInteger(position) || position < 1 || position > 10) {
      await interaction.reply({ content: "That reward selection expired. Reopen the reward editor.", flags: MessageFlags.Ephemeral }); return true;
    }
    const setting = await getLiveBoardSetting(prisma, interaction.guildId);
    const rules = Array.isArray(setting.rewardRules) ? setting.rewardRules : [];
    const key = { periodType, metric: selectedMetric, position };
    const existing = liveRewardRule(rules, periodType, selectedMetric, position);
    if (action === "live-reward-role") {
      const role = await interaction.guild.roles.fetch(selectedId).catch(() => null);
      const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe().catch(() => null);
      if (!role || role.managed || role.id === interaction.guild.id || !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= botMember.roles.highest.position) {
        await interaction.reply({ content: "That role cannot be granted. Avero needs Manage Roles and its highest role must be above the selected role.", flags: MessageFlags.Ephemeral }); return true;
      }
      const next = [...rules.filter((rule) => !(rule.periodType === periodType && rule.metric === selectedMetric && rule.position === position)), { ...existing, ...key, roleId: role.id }];
      await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { rewardRules: next } });
    } else {
      const item = SHOP_ITEMS.find((candidate) => candidate.id === selectedId && !candidate.hidden && candidate.category !== "legacy_badges");
      if (!item) { await interaction.reply({ content: "That shop item is unavailable.", flags: MessageFlags.Ephemeral }); return true; }
      const next = [...rules.filter((rule) => !(rule.periodType === periodType && rule.metric === selectedMetric && rule.position === position)), { ...existing, ...key, itemId: item.id }];
      await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { rewardRules: next } });
    }
    await interaction.update(await liveRewardPositionPanel(prisma, interaction.guildId, periodType, selectedMetric, position)); return true;
  }
  if (action === "live-channel") {
    const key = extra;
    const channelId = interaction.values?.[0];
    if (!["daily", "weekly"].includes(key) || !ROLE_ID_PATTERN.test(channelId || "")) {
      await (interaction.deferred ? interaction.editReply({ content: "Invalid channel selection.", components: [] }) : interaction.update({ content: "Invalid channel selection.", components: [] }));
      return true;
    }
    const selectedChannel = await interaction.guild.channels.fetch(channelId).catch(() => null);
    if (!selectedChannel?.isTextBased?.() || !selectedChannel.messages) {
      await (interaction.deferred ? interaction.editReply({ content: "Choose a standard text or announcement channel.", components: [] }) : interaction.update({ content: "Choose a standard text or announcement channel.", components: [] }));
      return true;
    }
    const botMember = await interaction.guild.members.fetchMe();
    const botPermissions = selectedChannel.permissionsFor(botMember);
    if (!botPermissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory])) {
      await (interaction.deferred ? interaction.editReply({ content: "Avero needs View Channel, Send Messages, and Read Message History in that channel.", components: [] }) : interaction.update({ content: "Avero needs View Channel, Send Messages, and Read Message History in that channel.", components: [] }));
      return true;
    }
    const setting = await prisma.activityBoardSetting.upsert({ where: { guildId: interaction.guildId }, create: { guildId: interaction.guildId }, update: {} });
    const previousChannelId = setting[key + "ChannelId"];
    const previousMessageId = setting[key + "MessageId"];
    if (previousChannelId && previousMessageId && previousChannelId !== channelId) {
      const previousChannel = await interaction.client.channels.fetch(previousChannelId).catch(() => null);
      const previousMessage = previousChannel?.messages ? await previousChannel.messages.fetch(previousMessageId).catch(() => null) : null;
      if (previousMessage) await previousMessage.delete().catch(() => {});
    }
    await prisma.activityBoardSetting.update({ where: { guildId: interaction.guildId }, data: { [key + "ChannelId"]: channelId, ...(previousChannelId !== channelId ? { [key + "MessageId"]: null } : {}) } });
    await (interaction.deferred ? interaction.editReply({ content: "Saved the " + key + " leaderboard channel. Avero will create or update one persistent post there.", components: [] }) : interaction.update({ content: "Saved the " + key + " leaderboard channel. Avero will create or update one persistent post there.", components: [] }));
    return true;
  }
  if (action === "bonus-role" || action === "bonus-user") {
    const targetId = action === "bonus-user" ? selectedConfigUserId(interaction) : interaction.values?.[0];
    const mode = extra;
    if (!["edit", "remove"].includes(mode) || !ROLE_ID_PATTERN.test(targetId || "")) {
      const finish = interaction.deferred ? interaction.editReply.bind(interaction) : interaction.update.bind(interaction);
      await finish({ content: "That role or member selection was invalid.", components: [] });
      return true;
    }
    const isUser = action === "bonus-user";
    const target = isUser
      ? await interaction.guild.members.fetch(targetId).catch(() => null)
      : await interaction.guild.roles.fetch(targetId).catch(() => null);
    if (!target || (!isUser && (target.id === interaction.guild.id || target.managed))) {
      const finish = interaction.deferred ? interaction.editReply.bind(interaction) : interaction.update.bind(interaction);
      await finish({ content: isUser ? "Choose a current server member." : "Choose a regular server role.", components: [] });
      return true;
    }
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const rules = Array.isArray(settings.roleBonusRules) ? settings.roleBonusRules : [];
    const key = isUser ? "userId" : "roleId";
    if (mode === "remove") {
      const next = rules.filter((rule) => rule[key] !== targetId);
      await updateGuildSettings(prisma, interaction.guildId, { roleBonusRules: next });
      const finish = interaction.deferred ? interaction.editReply.bind(interaction) : interaction.update.bind(interaction);
      await finish({ content: next.length === rules.length ? target.toString() + " did not have a configured rule." : "Removed the custom reward/vote rule for " + target.toString() + ".", components: [] });
      return true;
    }
    const existing = rules.find((rule) => rule[key] === targetId);
    const modal = new ModalBuilder()
      .setCustomId("avero-config-modal|" + (isUser ? "user-vote-limit|" : "role-bonus|") + targetId)
      .setTitle(isUser ? "Personal reputation vote limit" : "Role rewards & vote limit");
    if (isUser) {
      modal.addComponents(textInput("voteLimit", "Reputation votes per UTC day (3–50)", existing?.voteLimit ?? 3, { required: true, maxLength: 2 }));
    } else {
      modal.addComponents(
        textInput("bonusCoins", "Daily bonus coins (0–100000)", existing?.coins ?? 0, { required: true }),
        textInput("bonusGems", "Daily bonus gems (0–100000)", existing?.gems ?? 0, { required: true }),
        textInput("voteLimit", "Reputation votes per UTC day (3–50)", existing?.voteLimit ?? 3, { required: true, maxLength: 2 })
      );
    }
    await interaction.showModal(modal);
    return true;
  }
  if (action === "reaction-cancel" || action === "reaction-user-cancel") {
    await interaction.update({ content: "Reaction perk editing cancelled.", components: [] });
    return true;
  }

  if (action === "reaction-ignore-channels" || action === "reaction-allow-channels") {
    const settings = await getAutoReactionSettings(prisma, interaction.guildId);
    const selected = [...new Set((interaction.values || []).filter((id) => ROLE_ID_PATTERN.test(id)))];
    const ignoredChannelIds = action === "reaction-ignore-channels"
      ? [...new Set([...settings.ignoredChannelIds, ...selected])]
      : settings.ignoredChannelIds.filter((id) => !selected.includes(id));
    await updateAutoReactionSettings(prisma, interaction.guildId, { ignoredChannelIds });
    await interaction.update({ content: action === "reaction-ignore-channels" ? "Saved ignored channels. Reaction perks will skip those channels." : "Selected channels are allowed again.", components: [] });
    return true;
  }

  if (action === "reaction-user-paste") {
    if (!ROLE_ID_PATTERN.test(extra || "")) {
      await interaction.reply({ content: "That member selection was invalid.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const member = await interaction.guild.members.fetch(extra).catch(() => null);
    if (!member) {
      await interaction.reply({ content: "That member is no longer available.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const input = new TextInputBuilder().setCustomId("reactionEmoji").setLabel("Paste one emoji").setPlaceholder("🔥 or <:name:id>").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
    await interaction.showModal(new ModalBuilder().setCustomId("avero-config-modal|reaction-emoji|user|" + extra).setTitle("Paste reaction emoji").addComponents(new ActionRowBuilder().addComponents(input)));
    return true;
  }

  if (action === "reaction-paste") {
    const roleId = extra;
    if (!ROLE_ID_PATTERN.test(roleId || "")) {
      await interaction.reply({ content: "That role selection was invalid. Please start again.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.id === interaction.guild.id || role.managed) {
      await interaction.reply({ content: "That role is no longer available. Please start again.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.showModal(reactionEmojiModal(roleId));
    return true;
  }

  if (action === "reaction-user") {
    const mode = extra;
    const userId = selectedConfigUserId(interaction);
    if (!["add", "remove"].includes(mode) || !ROLE_ID_PATTERN.test(userId || "")) {
      await interaction.update({ content: "That member selection was invalid.", components: [] }); return true;
    }
    const member = await interaction.guild.members.fetch(userId).catch(() => null);
    if (!member) { await interaction.update({ content: "That member is no longer in this server.", components: [] }); return true; }
    if (mode === "remove") {
      const removed = await removeAutoReactionUserPerk(prisma, interaction.guildId, userId);
      await interaction.update({ content: removed ? "Removed the reaction perk for " + member.toString() + "." : member.toString() + " did not have a personal reaction perk.", components: [] });
      return true;
    }
    const customEmojis = [...(await interaction.guild.emojis.fetch().catch(() => new Map())).values()].filter((emoji) => emoji.available).sort((a,b) => (a.name||"").localeCompare(b.name||""));
    await interaction.update({ content: "Choose an emoji for " + member.toString() + ". You can also paste any Unicode or shared custom emoji.", components: emojiPickerRows(interaction.guild, userId, customEmojis.slice(0,25)).map((row) => {
      const json = row.toJSON();
      for (const component of json.components || []) {
        if (component.custom_id) component.custom_id = component.custom_id.replace("|reaction-", "|reaction-user-");
      }
      return json;
    }) });
    return true;
  }

  if (action === "reaction-role") {
    const mode = extra;
    const roleId = interaction.values?.[0];
    if (!["add", "remove"].includes(mode) || !ROLE_ID_PATTERN.test(roleId || "")) {
      await interaction.update({ content: "That role selection was invalid. Please try again.", components: [] });
      return true;
    }
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.id === interaction.guild.id || role.managed) {
      await interaction.update({ content: "Choose a regular server role that Avero can manage.", components: [] });
      return true;
    }
    if (mode === "remove") {
      const removed = await removeAutoReactionRolePerk(prisma, interaction.guildId, roleId);
      await interaction.update({
        content: removed ? "Removed the reaction perk for " + role.toString() + "." : role.toString() + " did not have a reaction perk.",
        components: []
      });
      return true;
    }

    const customEmojis = [...(await interaction.guild.emojis.fetch().catch(() => new Map())).values()]
      .filter((emoji) => emoji.available)
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    const visibleCustomCount = Math.min(customEmojis.length, 25);
    await interaction.update({
      content: "Choose a quick emoji below, or select **Paste any emoji** to enter any Unicode emoji or paste a custom emoji from any server Avero shares (including animated emojis)." +
        (customEmojis.length > 25 ? "\nThe custom emoji menu shows the first 25; paste any other server emoji using its copied emoji text." : "") +
        (customEmojis.length === 0 ? "\nThis server has no available custom emojis; you can still paste Unicode or a custom emoji from another server Avero shares." : ""),
      components: emojiPickerRows(interaction.guild, roleId, customEmojis.slice(0, visibleCustomCount))
    });
    return true;
  }

  if (action === "reaction-user-unicode" || action === "reaction-user-custom") {
    const userId = extra;
    const member = await interaction.guild.members.fetch(userId).catch(() => null);
    if (!member) {
      await interaction.update({ content: "That member is no longer available.", components: [] });
      return true;
    }
    let emoji;
    if (action === "reaction-user-unicode") {
      const selected = interaction.values?.[0];
      if (!UNICODE_REACTION_CHOICES.some(([value]) => value === selected)) {
        await interaction.update({ content: "Invalid emoji selection.", components: [] });
        return true;
      }
      emoji = selected;
    } else {
      const selected = await interaction.guild.emojis.fetch(interaction.values?.[0]).catch(() => null);
      if (!selected?.available) {
        await interaction.update({ content: "That custom emoji is no longer available.", components: [] });
        return true;
      }
      emoji = selected.toString();
    }
    await upsertAutoReactionUserPerk(prisma, interaction.guildId, userId, emoji);
    await interaction.update({ content: "Saved personal reaction perk: " + member.toString() + " → " + emoji + ".", components: [] });
    return true;
  }

  if (action === "reaction-unicode" || action === "reaction-custom") {
    const roleId = extra;
    if (!ROLE_ID_PATTERN.test(roleId || "")) {
      await interaction.update({ content: "That role selection was invalid.", components: [] });
      return true;
    }
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.managed || role.id === interaction.guild.id) {
      await interaction.update({ content: "That role is no longer available. Please start again.", components: [] });
      return true;
    }

    let emoji;
    if (action === "reaction-unicode") {
      const selected = interaction.values?.[0];
      if (!UNICODE_REACTION_CHOICES.some(([value]) => value === selected)) {
        await interaction.update({ content: "That Unicode emoji choice was invalid.", components: [] });
        return true;
      }
      emoji = selected;
    } else {
      const emojiId = interaction.values?.[0];
      const customEmoji = await interaction.guild.emojis.fetch(emojiId).catch(() => null);
      if (!customEmoji || !customEmoji.available) {
        await interaction.update({ content: "That custom emoji is no longer available in this server. Please choose another.", components: [] });
        return true;
      }
      emoji = customEmoji.toString();
    }

    await upsertAutoReactionRolePerk(prisma, interaction.guildId, roleId, emoji);
    await interaction.update({
      content: "Saved reaction perk: " + role.toString() + " → " + emoji + "\nAvero will add this reaction when a member with that role mentions another user.",
      components: []
    });
    return true;
  }

  await interaction.reply({ content: "That /config selection is no longer available. Reopen the relevant settings section and try again.", flags: MessageFlags.Ephemeral });
  return true;
}
