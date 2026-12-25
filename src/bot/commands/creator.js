import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } from "discord.js";
import { bold, createCollapsible, createPanel, discordTimestamp, escapeMarkdown, getAssetSymbol, getServerEmoji, maskedLink, THEME, userMention } from "../../../averoui/index.js";
import { randomBytes } from "node:crypto";
import {
  createCreatorApplication, decideCreatorApplication, deletePendingCreatorApplication, getLatestCreatorApplication,
  isApprovedCreator, recordCreatorVideo, setCreatorApplicationMessage, withdrawPendingCreatorApplication
} from "../../db/creator-repository.js";
import { getGuildSettings } from "../../db/guild-settings-repository.js";
import { getCreatorDashboard, getCreatorLeaderboard } from "../../db/creator-complete-repository.js";
import { processCreatorMilestoneRewards } from "../creator-rewards.js";
import { createCreatorOAuthState, setCreatorInviteTrackingOptOut } from "../../db/creator-complete-repository.js";
import { creatorAuthorizationUrl, revokeCreatorPlatformConnection } from "../creator-oauth.js";
import { startCreatorConversation, closeCreatorConversationAndNotify } from "../creator-conversations.js";
import { getCreatorApplication } from "../../db/creator-repository.js";

const PLATFORM_HOSTS = Object.freeze({
  youtube: new Set(["youtube.com", "www.youtube.com", "youtu.be", "m.youtube.com"]),
  tiktok: new Set(["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"])
});

export function normalizeCreatorProfileUrl(value) {
  if (typeof value !== "string") return null;
  // Discord/mobile keyboards can append invisible Unicode format characters
  // (notably U+2060 WORD JOINER) to pasted URLs. Remove literal and encoded
  // forms before parsing so the stored and displayed link remains usable.
  const cleaned = value.trim()
    .replace(/\p{Cf}/gu, "")
    .replace(/\\u(?:200b|200c|200d|2060|feff)/gi, "")
    .replace(/%(?:E2%80%8B|E2%80%8C|E2%80%8D|E2%81%A0|EF%BB%BF)/gi, "");
  if (!cleaned || cleaned.length > 500) return null;
  let url;
  try { url = new URL(cleaned); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return url.toString();
}

export function validateCreatorUrl(value, platform) {
  const normalized = normalizeCreatorProfileUrl(value);
  if (!normalized) return false;
  const url = new URL(normalized);
  return Boolean(PLATFORM_HOSTS[platform]?.has(url.hostname.toLowerCase()));
}

export function creatorResponseIsEphemeral(action) {
  return action !== "leaderboard";
}

function creatorPanel({ eyebrow = "AVERO / CREATOR BOOST", title, description, sections = [], accentColor = THEME.colors.primary, footer = "Avero Creator Boost" }) {
  const brand = getServerEmoji("brand-mark-svg", "⚡");
  return createPanel({
    eyebrow: brand + "  " + eyebrow,
    title,
    description,
    sections: sections.slice(0, 6),
    accentColor,
    footer
  });
}

function creatorStatusLabel(status) {
  const labels = {
    pending: getServerEmoji("timer", "◷") + " Pending review",
    approved: getServerEmoji("success", "✓") + " Approved",
    rejected: getServerEmoji("error", "×") + " Not approved",
    withdrawn: getServerEmoji("warning", "—") + " Withdrawn"
  };
  return labels[status] ?? "Unknown status";
}

function creatorMetric(label, value) {
  return bold(label) + " · " + value;
}

function formatCreatorCount(value) {
  const numeric = typeof value === "bigint"
    ? value
    : typeof value === "string" && /^\d+$/.test(value)
      ? BigInt(value)
      : Number(value ?? 0);
  return new Intl.NumberFormat("en").format(numeric);
}

function creatorNotice(title, description, accentColor = THEME.colors.primary, footer = "Avero Creator Boost") {
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [creatorPanel({ title, description, accentColor, footer })]
  };
}

function creatorEphemeralNotice(title, description, accentColor = THEME.colors.primary) {
  return {
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    components: [creatorPanel({ title, description, accentColor })]
  };
}

async function sendToChannel(channel, payload) {
  if (!channel || !channel.isTextBased?.() || typeof channel.send !== "function") {
    throw new TypeError("Choose a text channel where Avero can post messages.");
  }
  const permissions = channel.permissionsFor(channel.guild.members.me);
  if (!permissions?.has(["ViewChannel", "SendMessages"])) {
    throw new RangeError("Avero needs View Channel and Send Messages in that channel.");
  }
  return channel.send({ ...payload, allowedMentions: { parse: [] } });
}

export function normalizeCreatorPlatform(value) {
  const normalized = typeof value === "string" ? value.trim().toLowerCase().replace(/\s+/g, "") : "";
  if (["youtube", "yt"].includes(normalized)) return "youtube";
  if (["tiktok", "tik-tok"].includes(normalized)) return "tiktok";
  return null;
}

export function showCreatorApplicationModal(interaction) {
  const platform = new TextInputBuilder()
    .setCustomId("platform")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(20)
    .setPlaceholder("YouTube or TikTok");
  const profileUrl = new TextInputBuilder()
    .setCustomId("profile_url")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(500)
    .setPlaceholder("https://www.youtube.com/@yourname");
  const about = new TextInputBuilder()
    .setCustomId("about")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(500)
    .setPlaceholder("Your niche, content style, audience and plans for the server.");
  const modal = new ModalBuilder()
    .setCustomId("avero-creator-apply|" + interaction.user.id)
    .setTitle("Creator Boost application")
    .addLabelComponents(
      new LabelBuilder().setLabel("Platform").setDescription("Select YouTube or TikTok.").setTextInputComponent(platform),
      new LabelBuilder().setLabel("Public profile URL").setDescription("Paste your public creator profile link, not a video link.").setTextInputComponent(profileUrl),
      new LabelBuilder().setLabel("Your content").setDescription("Share your niche, style and what you would bring to the server (500 characters max).").setTextInputComponent(about)
    );
  return interaction.showModal(modal);
}

export async function handleCreatorApplicationModal(interaction, prisma) {
  const [, ownerId] = interaction.customId.split("|");
  if (ownerId !== interaction.user.id) {
    await interaction.reply(creatorEphemeralNotice("Form unavailable", "That Creator Boost form belongs to another member.", THEME.colors.danger));
    return true;
  }
  if (!interaction.guildId) {
    await interaction.reply(creatorEphemeralNotice("Server required", "Creator Boost applications are available inside a server.", THEME.colors.warning));
    return true;
  }
  const platform = normalizeCreatorPlatform(interaction.fields.getTextInputValue("platform"));
  if (!platform) {
    await interaction.reply(creatorEphemeralNotice("Platform not supported", "Choose YouTube or TikTok, then submit the form again.", THEME.colors.warning));
    return true;
  }
  const profileUrl = normalizeCreatorProfileUrl(interaction.fields.getTextInputValue("profile_url"));
  if (!profileUrl || !validateCreatorUrl(profileUrl, platform)) {
    await interaction.reply(creatorEphemeralNotice("Profile link not accepted", "Use a public HTTPS YouTube or TikTok profile link that matches your selected platform.", THEME.colors.warning));
    return true;
  }
  const about = interaction.fields.getTextInputValue("about").trim();
  if (!about) {
    await interaction.reply(creatorEphemeralNotice("Content description required", "Add a short description of your niche, style and what you would bring to the server.", THEME.colors.warning));
    return true;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guildSettings = await getGuildSettings(prisma, interaction.guildId);
  const creatorSettings = guildSettings.creatorBoostSettings ?? {};
  if (creatorSettings.enabled === false) {
    await interaction.editReply(creatorNotice("Creator Boost is paused", "The server team has temporarily paused new applications and submissions.", THEME.colors.warning));
    return true;
  }
  const channel = creatorSettings.applicationChannelId
    ? await interaction.guild.channels.fetch(creatorSettings.applicationChannelId).catch(() => null)
    : null;
  if (!channel || channel.type !== ChannelType.GuildText) {
    await interaction.editReply(creatorNotice("Applications channel missing", "Staff must choose a private server text channel in /config → Creator Boost.", THEME.colors.warning));
    return true;
  }
  if (channel.permissionsFor(interaction.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false) {
    await interaction.editReply(creatorNotice("Applications channel must be private", "The configured channel is visible to @everyone. Staff must restrict it before applications can be accepted.", THEME.colors.warning));
    return true;
  }

  const saved = await createCreatorApplication(prisma, {
    guildId: interaction.guildId, userId: interaction.user.id, platform, profileUrl, about
  });
  if (!saved.created) {
    await interaction.editReply(creatorNotice(
      saved.application.status === "approved" ? "Already approved" : "Application already pending",
      saved.application.status === "approved"
        ? "You are already an approved Creator Boost member. Use /creator submit to share a video."
        : "You already have a pending application. Staff will review it soon. Use /creator status to check progress.",
      THEME.colors.muted
    ));
    return true;
  }

  const applicationPanel = creatorPanel({
    eyebrow: "STAFF REVIEW · NEW APPLICATION",
    title: "New creator application",
    description: "Review the creator profile and content, then approve, reject or ask a question.",
    sections: [
      creatorMetric("Applicant", userMention(interaction.user.id)),
      creatorMetric("Platform", platform === "youtube" ? "YouTube" : "TikTok"),
      creatorMetric("Profile", maskedLink("Open profile", normalizeCreatorProfileUrl(profileUrl) ?? profileUrl)),
      "**Content**\n" + escapeMarkdown(about),
      "**Application ID** · `" + saved.application.id + "`"
    ],
    footer: "Private staff review · applicant is notified after a decision"
  });
  const controls = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("avero-creator|ask|" + saved.application.id).setLabel("Ask questions").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("avero-creator|approve|" + saved.application.id).setLabel("Approve creator").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("avero-creator|reject|" + saved.application.id).setLabel("Reject").setStyle(ButtonStyle.Danger)
  );
  let applicationMessage;
  try {
    applicationPanel.addActionRowComponents(controls);
    applicationMessage = await sendToChannel(channel, {
      flags: MessageFlags.IsComponentsV2,
      components: [applicationPanel]
    });
    await setCreatorApplicationMessage(prisma, saved.application.id, channel.id, applicationMessage.id);
  } catch {
    if (applicationMessage) await applicationMessage.delete().catch(() => {});
    await deletePendingCreatorApplication(prisma, saved.application.id).catch(() => {});
    await interaction.editReply(creatorNotice("Application not sent", "Avero could not post the review card, so the pending application was removed. Staff should check channel permissions before you try again.", THEME.colors.danger));
    return true;
  }
  await interaction.editReply(creatorNotice("Application submitted", "Your application was sent to " + channel.toString() + ". You will receive a DM when staff review it.", THEME.colors.success, "Use /creator status to check progress"));
  return true;
}

export function canReviewCreatorApplication(member, reviewerRoleIds = [], memberPermissions) {
  const configuredRoles = Array.isArray(reviewerRoleIds) ? reviewerRoleIds : [];
  const memberRoleIds = member?.roles?.cache
    ? [...member.roles.cache.keys()]
    : Array.isArray(member?.roles) ? member.roles : [];
  const hasReviewerRole = configuredRoles.some((roleId) => memberRoleIds.includes(roleId));
  const isServerManager = memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false;
  return configuredRoles.length ? hasReviewerRole || isServerManager : isServerManager;
}

export function showCreatorRejectionModal(interaction, applicationId) {
  const reason = new TextInputBuilder()
    .setCustomId("reason")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMinLength(3)
    .setMaxLength(500)
    .setPlaceholder("Explain why this application was not approved.");
  const modal = new ModalBuilder()
    .setCustomId("avero-creator-reject|" + applicationId)
    .setTitle("Reject creator application")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Reason for rejection")
        .setDescription("Required · This feedback will be sent privately to the applicant.")
        .setTextInputComponent(reason)
    );
  return interaction.showModal(modal);
}

export async function handleCreatorRejectionModal(interaction, prisma) {
  const [, applicationId] = interaction.customId.split("|");
  const reason = interaction.fields.getTextInputValue("reason").trim();
  if (reason.length < 3 || reason.length > 500) {
    await interaction.reply(creatorEphemeralNotice("Reason required", "Enter a rejection reason between 3 and 500 characters.", THEME.colors.warning));
    return true;
  }
  if (!interaction.guildId) {
    await interaction.reply(creatorEphemeralNotice("Server required", "Creator Boost reviews are only available inside a server.", THEME.colors.warning));
    return true;
  }
  const settings = await getGuildSettings(prisma, interaction.guildId);
  const reviewerRoleIds = settings.creatorBoostSettings?.reviewerRoleIds ?? [];
  if (!canReviewCreatorApplication(interaction.member, reviewerRoleIds, interaction.memberPermissions)) {
    await interaction.reply(creatorEphemeralNotice("Reviewer access required", "You no longer have permission to review Creator Boost applications.", THEME.colors.warning));
    return true;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await decideCreatorApplication(prisma, {
    applicationId,
    guildId: interaction.guildId,
    reviewerId: interaction.user.id,
    decision: "rejected",
    reason
  });
  if (result.status !== "updated") {
    await interaction.editReply({ content: result.status === "already_decided"
      ? "This application has already been reviewed."
      : "This application could not be found. Refresh the staff review panel." });
    return true;
  }
  const application = result.application;
  const reviewPanel = creatorPanel({
    eyebrow: "STAFF REVIEW · COMPLETED",
    title: "Application not approved",
    description: "<@" + application.userId + ">’s Creator Boost application was not approved.",
    sections: [
      "**Application** · `" + application.id + "`",
      "**Reviewed by** · <@" + interaction.user.id + ">",
      "**Status** · Not approved",
      "**Rejection reason**\n" + escapeMarkdown(reason).slice(0, 700)
    ],
    accentColor: THEME.colors.danger,
    footer: "Staff review complete · review controls closed"
  });
  const channel = await interaction.guild.channels.fetch(application.applicationChannelId).catch(() => null);
  const message = channel?.messages ? await channel.messages.fetch(application.applicationMessageId).catch(() => null) : null;
  if (message) {
    await message.edit({
      flags: MessageFlags.IsComponentsV2,
      components: [reviewPanel],
      allowedMentions: { parse: [] }
    }).catch(() => {});
  }
  const applicant = await interaction.client.users.fetch(application.userId).catch(() => null);
  if (applicant) {
    await applicant.send({
      flags: MessageFlags.IsComponentsV2,
      components: [creatorPanel({
        eyebrow: "AVERO / CREATOR BOOST · APPLICATION UPDATE",
        title: "Application update",
        description: "Thanks for applying. Your Creator Boost application was not approved this time.",
        sections: ["**Staff feedback**\n" + escapeMarkdown(reason).slice(0, 700)],
        accentColor: THEME.colors.muted,
        footer: "Avero · Creator Boost"
      })],
      allowedMentions: { parse: [] }
    }).catch(() => {});
  }
  await interaction.editReply({ content: "Application rejected. The reason was saved and sent privately to the applicant." });
  return true;
}

export async function handleCreatorReviewButton(interaction, prisma) {
  const [, action, applicationId] = interaction.customId.split("|");
  if (!["ask", "approve", "reject", "close"].includes(action) || !applicationId) return false;
  if (!interaction.guildId) { await interaction.reply(creatorEphemeralNotice("Server required", "Creator Boost reviews are only available inside a server.", THEME.colors.warning)); return true; }
  const settings = await getGuildSettings(prisma, interaction.guildId);
  const reviewerRoleIds = settings.creatorBoostSettings?.reviewerRoleIds ?? [];
  if (!canReviewCreatorApplication(interaction.member, reviewerRoleIds, interaction.memberPermissions)) {
    await interaction.reply(creatorEphemeralNotice("Reviewer access required", reviewerRoleIds.length ? "You need one of the configured Creator Boost reviewer roles to review applications." : "Only members with Manage Server can review Creator Boost applications until reviewer roles are configured.", THEME.colors.warning)); return true;
  }
  if (action === "ask") {
    await interaction.deferUpdate();
    const application = await getCreatorApplication(prisma, applicationId, interaction.guildId);
    if (!application || application.status !== "pending") {
      await interaction.followUp({ content: "Only pending Creator Boost applications can start a staff conversation.", flags: MessageFlags.Ephemeral });
      return true;
    }
    try {
      const result = await startCreatorConversation(interaction, prisma, application);
      await interaction.followUp({
        content: result.created
          ? "Private DM conversation opened. Applicant replies will appear in " + result.thread.toString() + "."
          : "The existing private DM conversation is active in " + result.thread.toString() + ".",
        flags: MessageFlags.Ephemeral
      });
    } catch (error) {
      await interaction.followUp({
        content: error instanceof RangeError || error instanceof TypeError ? error.message : "Avero couldn't start the private conversation. Check the bot's channel permissions and try again.",
        flags: MessageFlags.Ephemeral
      });
    }
    return true;
  }
  if (action === "reject") {
    const application = await getCreatorApplication(prisma, applicationId, interaction.guildId);
    if (!application || application.status !== "pending") {
      await interaction.reply(creatorEphemeralNotice("Application unavailable", "Only pending Creator Boost applications can be rejected.", THEME.colors.warning));
      return true;
    }
    await showCreatorRejectionModal(interaction, applicationId);
    return true;
  }
  if (action === "close") {
    const application = await getCreatorApplication(prisma, applicationId, interaction.guildId);
    if (!application || application.conversationThreadId !== interaction.channelId || application.conversationStatus !== "open") {
      await interaction.reply(creatorEphemeralNotice("Conversation closed", "That Creator Boost conversation is no longer active.", THEME.colors.muted));
      return true;
    }
    await interaction.deferUpdate();
    await closeCreatorConversationAndNotify(application, interaction, prisma);
    await interaction.channel.setArchived(true, "Creator Boost staff conversation closed").catch(() => {});
    return true;
  }
  await interaction.deferUpdate();
  const result = await decideCreatorApplication(prisma, {
    applicationId,
    guildId: interaction.guildId,
    reviewerId: interaction.user.id,
    decision: action === "approve" ? "approved" : "rejected"
  });
  if (result.status === "missing") {
    await interaction.editReply({
      flags: MessageFlags.IsComponentsV2,
      components: [creatorPanel({
        eyebrow: "STAFF REVIEW",
        title: "Application unavailable",
        description: "This application could not be found. It may have been removed or the review link may be outdated.",
        footer: "Reopen Creator Boost in /config to review current applications"
      })]
    });
    return true;
  }
  if (result.status === "already_decided") {
    await interaction.editReply({
      flags: MessageFlags.IsComponentsV2,
      components: [creatorPanel({
        eyebrow: "STAFF REVIEW",
        title: "Already reviewed",
        description: "This application was already reviewed as **" + result.application.status + "**.",
        footer: "No further action is needed"
      })]
    });
    return true;
  }
  const application = result.application;
  const approved = action === "approve";
  const reviewPanel = creatorPanel({
    eyebrow: "STAFF REVIEW · COMPLETED",
    title: approved ? "Creator approved" : "Application not approved",
    description: approved
      ? "<@" + application.userId + "> has been approved for Creator Boost."
      : "<@" + application.userId + ">’s Creator Boost application was not approved.",
    sections: [
      "**Application** · `" + application.id + "`",
      "**Reviewed by** · <@" + interaction.user.id + ">",
      "**Status** · " + (approved ? "Approved" : "Not approved")
    ],
    accentColor: approved ? THEME.colors.success : THEME.colors.danger,
    footer: "Staff review complete · review controls closed"
  });
  await interaction.editReply({
    flags: MessageFlags.IsComponentsV2,
    components: [reviewPanel],
    allowedMentions: { parse: [] }
  });
  const applicant = await interaction.client.users.fetch(application.userId).catch(() => null);
  if (applicant) {
    const approved = action === "approve";
    await applicant.send({
      flags: MessageFlags.IsComponentsV2,
      components: [creatorPanel({
        eyebrow: "AVERO / CREATOR BOOST · APPLICATION UPDATE",
        title: approved ? "You’re approved!" : "Application update",
        description: approved
          ? "Your Creator Boost application was approved. You can now share eligible YouTube and TikTok videos with **/creator submit**."
          : "Thanks for applying. Your Creator Boost application was not approved this time. You can contact the server staff if you’d like feedback.",
        sections: approved ? ["**Next step** · Use `/creator submit` to share a public video in the server showcase."] : [],
        accentColor: approved ? THEME.colors.success : THEME.colors.muted,
        footer: "Avero · Creator Boost"
      })],
      allowedMentions: { parse: [] }
    }).catch(() => {});
  }
  return true;
}

export const creatorCommand = Object.freeze({
  data: Object.freeze({
    name: "creator",
    description: "Creator applications, submissions and insights.",
    options: [
      { type: 1, name: "apply", description: "Apply to join this server’s Creator Boost programme." },
      { type: 1, name: "status", description: "Check your Creator Boost application status and next steps." },
      { type: 1, name: "withdraw", description: "Withdraw your pending Creator Boost application." },
      { type: 1, name: "submit", description: "Post a new video in the creator showcase.", options: [
        { type: 3, name: "platform", description: "Where was the video published?", required: true, choices: [
          { name: "YouTube", value: "youtube" }, { name: "TikTok", value: "tiktok" }
        ] },
        { type: 3, name: "video_url", description: "Public link to your video.", required: true, max_length: 500 },
        { type: 3, name: "title", description: "Short title for the announcement.", required: true, max_length: 150 },
      ] },
      { type: 1, name: "dashboard", description: "View your Creator Boost stats and milestone progress." },
      { type: 1, name: "leaderboard", description: "Rank creators by submissions or attributed invites.", options: [
        { type: 3, name: "metric", description: "Choose the leaderboard metric.", required: true, choices: [
          { name: "Video submissions", value: "videos" }, { name: "Attributed invites", value: "invites" }, { name: "Platform views", value: "views" }
        ] },
        { type: 3, name: "period", description: "Choose the time range.", required: false, choices: [
          { name: "All time", value: "all_time" }, { name: "Last 30 days", value: "30_days" }, { name: "Last 7 days", value: "7_days" }
        ] }
      ] },
      { type: 1, name: "privacy", description: "Choose whether Creator Boost may attribute server invites to you.", options: [
        { type: 5, name: "track_invites", description: "Allow invite attribution for your Creator Boost stats and rewards.", required: true }
      ] },
      { type: 1, name: "connect", description: "Connect your YouTube or TikTok account for automatic upload monitoring.", options: [
        { type: 3, name: "platform", description: "Choose an account to connect.", required: true, choices: [
          { name: "YouTube", value: "youtube" }, { name: "TikTok", value: "tiktok" }
        ] }
      ] },
      { type: 1, name: "disconnect", description: "Disconnect an automatically monitored creator account.", options: [
        { type: 3, name: "platform", description: "Choose an account to disconnect.", required: true, choices: [
          { name: "YouTube", value: "youtube" }, { name: "TikTok", value: "tiktok" }
        ] }
      ] },
    ]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Creator Boost requires a database client.");
    const action = interaction.options.getSubcommand();
    if (action === "apply") {
      await showCreatorApplicationModal(interaction);
      return;
    }
    await interaction.deferReply(creatorResponseIsEphemeral(action) ? { flags: MessageFlags.Ephemeral } : {});
    if (!interaction.guildId) {
      await interaction.editReply(creatorNotice("Server required", "Creator Boost is available inside a server.", THEME.colors.warning));
      return;
    }
    const guildSettings = await getGuildSettings(prisma, interaction.guildId);
    const creatorSettings = guildSettings.creatorBoostSettings ?? {};
    if (creatorSettings.enabled === false && !["disconnect", "privacy", "dashboard", "leaderboard", "status", "withdraw"].includes(action)) { await interaction.editReply(creatorNotice("Creator Boost is paused", "The server team has temporarily paused this feature.", THEME.colors.warning)); return; }
    if (action === "status") {
      const application = await getLatestCreatorApplication(prisma, interaction.guildId, interaction.user.id);
      if (!application) {
        await interaction.editReply({ flags: MessageFlags.IsComponentsV2, components: [creatorPanel({
          title: "No application yet", description: "You have not applied to Creator Boost in this server.",
          sections: ["Use **/creator apply** to send your profile to the staff team."],
          footer: "Your application and creator data stay scoped to this server"
        })] });
        return;
      }
      const sections = [
        creatorMetric("Status", creatorStatusLabel(application.status)),
        creatorMetric("Submitted", discordTimestamp(application.createdAt, "R")),
        creatorMetric("Platform", application.platform === "youtube" ? "YouTube" : "TikTok"),
        creatorMetric("Profile", maskedLink("Open your profile", normalizeCreatorProfileUrl(application.profileUrl) ?? application.profileUrl))
      ];
      if (application.reviewedAt) sections.push(creatorMetric("Last update", discordTimestamp(application.reviewedAt, "R")));
      if (application.status === "rejected" && application.reviewReason && application.reviewReason !== "Withdrawn by applicant") sections.push("**Staff feedback**\n" + escapeMarkdown(application.reviewReason).slice(0, 700));
      if (application.status === "approved") sections.push("**Next step**\nUse /creator submit to share a public video in the server showcase.");
      if (application.status === "pending") sections.push("**While you wait**\nStaff can ask follow-up questions by DM. Use /creator withdraw if you no longer want to apply.");
      await interaction.editReply({ flags: MessageFlags.IsComponentsV2, components: [creatorPanel({
        title: "Your application", description: "Creator Boost · " + creatorStatusLabel(application.status), sections,
        accentColor: application.status === "approved" ? THEME.colors.success : application.status === "rejected" ? THEME.colors.danger : THEME.colors.primary,
        footer: "Use /creator status any time to check this application"
      })] });
      return;
    }
    if (action === "withdraw") {
      const result = await withdrawPendingCreatorApplication(prisma, interaction.guildId, interaction.user.id);
      if (!result.withdrawn) {
        const status = result.application?.status;
        const description = !result.application ? "You do not have a Creator Boost application to withdraw."
          : status === "approved" ? "Your application is already approved. Contact server staff if you want to leave Creator Boost."
          : status === "pending" ? "Your application changed while this request was being processed. Run /creator status and try again."
          : "There is no pending application to withdraw. Current status: **" + (status ?? "unknown") + "**.";
        await interaction.editReply({ flags: MessageFlags.IsComponentsV2, components: [creatorPanel({ title: "Nothing to withdraw", description, accentColor: THEME.colors.muted })] });
        return;
      }
      const application = result.application;
      if (application.applicationChannelId && application.applicationMessageId) {
        const channel = await interaction.guild.channels.fetch(application.applicationChannelId).catch(() => null);
        const message = await channel?.messages?.fetch(application.applicationMessageId).catch(() => null);
        if (message) await message.edit({ flags: MessageFlags.IsComponentsV2, components: [creatorPanel({
          eyebrow: "STAFF REVIEW · CLOSED", title: "Application withdrawn",
          description: "The applicant withdrew this Creator Boost application.",
          sections: [creatorMetric("Applicant", userMention(application.userId)), creatorMetric("Status", creatorStatusLabel("withdrawn"))],
          accentColor: THEME.colors.muted, footer: "Review controls removed"
        })] }).catch(() => {});
      }
      await interaction.editReply({ flags: MessageFlags.IsComponentsV2, components: [creatorPanel({
        title: "Application withdrawn",
        description: "Your pending Creator Boost application has been withdrawn. You can apply again whenever you are ready.",
        accentColor: THEME.colors.muted, footer: "Use /creator apply to start a new application"
      })] });
      return;
    }
    if (action === "dashboard") {
      await processCreatorMilestoneRewards(interaction.guild, prisma, interaction.user.id);
      const stats = await getCreatorDashboard(prisma, interaction.guildId, interaction.user.id);
      const number = formatCreatorCount;
      const platformCounts = Object.entries(stats.videosByPlatform).map(([name, count]) => (name === "youtube" ? "YouTube" : "TikTok") + ": **" + number(count) + "**").join(" · ") || "No videos yet";
      const inviteTrackingLabel = process.env.CREATOR_INVITE_ATTRIBUTION_ENABLED !== "true" ? "Server disabled" : !stats.approved ? "Not active" : stats.inviteTrackingOptOut ? "Off" : "On";
      const progress = stats.milestones.map((item) => (item.reached ? getServerEmoji("success", "✓") : "•") + " " + escapeMarkdown(item.name) + " — " + number(item.current) + "/" + number(item.threshold) + " " + item.metric).join("\n") || "No milestones configured by this server.";
      const rewardText = stats.rewards.length ? stats.rewards.map((item) => "**" + escapeMarkdown(item.milestoneName) + "** · " + (item.revokedAt ? "Revoked" : "Earned") + (item.coins ? " · " + getAssetSymbol("coin") + " " + number(item.coins) : " · role reward")).join("\n") : "No rewards earned yet.";
      const dashboard = creatorPanel({
        eyebrow: "PRIVATE CREATOR DASHBOARD",
        title: "Creator overview",
        description: stats.approved ? getServerEmoji("success", "✓") + " Creator status: **Approved**" + (stats.approvedAt ? " · " + discordTimestamp(stats.approvedAt, "D") : "") : getServerEmoji("info", "ℹ️") + " Creator status: **Not approved yet**",
        sections: [
          creatorMetric("Video submissions", number(stats.videoCount)) + "\n" + platformCounts,
          creatorMetric("Attributed invites", number(stats.inviteCount)) + "\nTracking: " + inviteTrackingLabel,
          creatorMetric("Platform performance", number(stats.views) + " views") + "\n" + number(stats.likes) + " likes · " + number(stats.comments) + " comments · " + number(stats.shares) + " shares"
        ],
        footer: "Private to you · /creator status · /creator privacy · /creator leaderboard"
      }).toJSON();
      dashboard.components.push(createCollapsible({
        items: [
          { label: "Milestone progress", description: "Current progress toward server rewards", components: [{ type: 10, content: progress.slice(0, 3500) }] },
          { label: "Earned rewards", description: "Creator Boost rewards and their status", components: [{ type: 10, content: rewardText.slice(0, 3500) }] }
        ]
      }));
      await interaction.editReply({ flags: MessageFlags.IsComponentsV2, components: [dashboard] });
      return;
    }
    if (action === "leaderboard") {
      const metric = interaction.options.getString("metric");
      const period = interaction.options.getString("period") ?? "all_time";
      const days = period === "7_days" ? 7 : period === "30_days" ? 30 : null;
      const since = days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null;
      const rows = await getCreatorLeaderboard(prisma, interaction.guildId, metric, 10, since);
      const description = rows.length ? rows.map((row, index) => "**" + (index + 1) + ".** " + userMention(row.userId) + " — " + formatCreatorCount(row.score) + (metric === "videos" ? " videos" : metric === "invites" ? " invites" : " views")).join("\n") : "No Creator Boost activity has been recorded yet.";
      const leaderboard = creatorPanel({
        eyebrow: "AVERO / CREATOR BOOST · PUBLIC RANKINGS",
        title: metric === "videos" ? "Video leaderboard" : metric === "invites" ? "Invite leaderboard" : "Platform views leaderboard",
        description: "Period: **" + (period === "7_days" ? "Last 7 days" : period === "30_days" ? "Last 30 days" : "All time") + "**",
        sections: [description],
        footer: "Public server leaderboard · rankings update as activity is recorded"
      });
      await interaction.editReply({ flags: MessageFlags.IsComponentsV2, components: [leaderboard], allowedMentions: { parse: [] } });
      return;
    }
    if (action === "privacy") {
      const trackInvites = interaction.options.getBoolean("track_invites");
      const result = await setCreatorInviteTrackingOptOut(prisma, interaction.guildId, interaction.user.id, !trackInvites);
      if (!result.updated) {
        await interaction.editReply(creatorNotice("Approval required", "Invite tracking preferences become available after your Creator Boost application is approved.", THEME.colors.warning));
      } else {
        await interaction.editReply(creatorNotice(
          trackInvites ? "Invite attribution enabled" : "Invite attribution disabled",
          trackInvites
            ? "New qualifying joins can count toward your Creator Boost stats and milestones."
            : "Previously stored invite-attribution records were deleted. Earned rewards remain unless staff revoke them; video submissions and platform metrics are unchanged.",
          trackInvites ? THEME.colors.success : THEME.colors.muted
        ));
      }
      return;
    }
    if (action === "connect") {
      if (!await isApprovedCreator(prisma, interaction.guildId, interaction.user.id)) {
        await interaction.editReply(creatorNotice("Approval required", "Your Creator Boost application must be approved before connecting an automatic upload source.", THEME.colors.warning));
        return;
      }
      const platform = interaction.options.getString("platform");
      const state = randomBytes(32).toString("base64url");
      const authorizationUrl = creatorAuthorizationUrl(platform, state);
      await createCreatorOAuthState(prisma, {
        state, guildId: interaction.guildId, userId: interaction.user.id, platform,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000)
      });
      await interaction.editReply({
        flags: MessageFlags.IsComponentsV2,
        components: [creatorPanel({
          title: "Connect " + (platform === "youtube" ? "YouTube" : "TikTok"),
          description: "Continue with the platform’s official authorization page. This one-time link expires in 10 minutes.",
          sections: [maskedLink("Authorize " + (platform === "youtube" ? "YouTube" : "TikTok"), authorizationUrl)],
          footer: "Avero never asks for your platform password",
          accentColor: THEME.colors.primary
        })]
      });
      return;
    }
    if (action === "disconnect") {
      const platform = interaction.options.getString("platform");
      const result = await revokeCreatorPlatformConnection(prisma, interaction.guildId, interaction.user.id, platform);
      await interaction.editReply(creatorNotice(
        !result ? "No connection found" : result.revoked ? "Account disconnected" : "Local connection removed",
        !result
          ? "No connected " + platform + " account was found."
          : result.revoked
            ? "Your " + (platform === "youtube" ? "YouTube" : "TikTok") + " authorization was revoked and its stored credentials were deleted."
            : "Your stored credentials were deleted, but Avero could not confirm remote token revocation. Also remove Avero from the platform’s connected-app settings.",
        !result ? THEME.colors.muted : result.revoked ? THEME.colors.success : THEME.colors.warning
      ));
      return;
    }
    const platform = interaction.options.getString("platform");
    if (action === "submit") {
      const videoUrl = interaction.options.getString("video_url")?.trim();
      if (!validateCreatorUrl(videoUrl, platform)) {
        await interaction.editReply(creatorNotice("Video link not accepted", "Use a public HTTPS YouTube or TikTok video link that matches the selected platform.", THEME.colors.warning));
        return;
      }
      if (!await isApprovedCreator(prisma, interaction.guildId, interaction.user.id)) {
        await interaction.editReply(creatorNotice("Approval required", "Video submissions unlock after staff approve your application. Use /creator apply to get started.", THEME.colors.warning));
        return;
      }
      const title = interaction.options.getString("title").trim();
      const channel = creatorSettings.showcaseChannelId ? await interaction.guild.channels.fetch(creatorSettings.showcaseChannelId).catch(() => null) : null;
      if (!channel) { await interaction.editReply(creatorNotice("Showcase channel missing", "Staff must set a text or announcement channel in /config → Creator Boost.", THEME.colors.warning)); return; }
      const showcasePanel = creatorPanel({
        eyebrow: "AVERO / CREATOR BOOST · NEW VIDEO",
        title: escapeMarkdown(title),
        description: "New creator submission · support their latest work.",
        sections: [
          creatorMetric("Creator", userMention(interaction.user.id)),
          "**Platform** · " + (platform === "youtube" ? "YouTube" : "TikTok"),
          creatorMetric("Watch", maskedLink("Open video", videoUrl))
        ],
        footer: "Shared with the server · Creator Boost"
      });
      const message = await sendToChannel(channel, {
        flags: MessageFlags.IsComponentsV2,
        components: [showcasePanel]
      });
      try {
        await recordCreatorVideo(prisma, {
          guildId: interaction.guildId, userId: interaction.user.id, platform,
          videoUrl, title, channelId: channel.id, messageId: message.id
        });
      } catch (error) {
        await message.delete().catch(() => {});
        if (error?.code === "P2002") {
          await interaction.editReply(creatorNotice("Already submitted", "That video is already listed in this server’s Creator Boost showcase.", THEME.colors.warning));
          return;
        }
        throw error;
      }
      await processCreatorMilestoneRewards(interaction.guild, prisma, interaction.user.id);
      await interaction.editReply(creatorNotice("Video shared", "Your video was posted in " + channel.toString() + " and added to your submission history.", THEME.colors.success));
      return;
    }
    await interaction.editReply(creatorNotice("Choose a creator action", "Use /creator apply to join Creator Boost or /creator submit to share a video.", THEME.colors.muted));
  }
});
