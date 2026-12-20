import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits } from "discord.js";
import { randomBytes } from "node:crypto";
import {
  createCreatorApplication, decideCreatorApplication, deletePendingCreatorApplication, isApprovedCreator,
  recordCreatorVideo, setCreatorApplicationMessage
} from "../../db/creator-repository.js";
import { getGuildSettings } from "../../db/guild-settings-repository.js";
import { getCreatorDashboard, getCreatorLeaderboard, listCreatorRewardMilestones, saveCreatorRewardMilestone } from "../../db/creator-complete-repository.js";
import { processCreatorMilestoneRewards } from "../creator-rewards.js";
import { createCreatorOAuthState, setCreatorInviteTrackingOptOut, revokeCreatorMilestone } from "../../db/creator-complete-repository.js";
import { creatorAuthorizationUrl, revokeCreatorPlatformConnection } from "../creator-oauth.js";

const PLATFORM_HOSTS = Object.freeze({
  youtube: new Set(["youtube.com", "www.youtube.com", "youtu.be", "m.youtube.com"]),
  tiktok: new Set(["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"])
});

export function validateCreatorUrl(value, platform) {
  if (typeof value !== "string" || value.length > 500) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  return Boolean(PLATFORM_HOSTS[platform]?.has(url.hostname.toLowerCase()));
}

function creatorEmbed(interaction, title, description, color) {
  return new EmbedBuilder()
    .setColor(color)
    .setAuthor({ name: "AVERO  /  CREATOR BOOST", iconURL: interaction.client.user.displayAvatarURL() })
    .setTitle(title)
    .setDescription(description)
    .addFields({ name: "Creator", value: interaction.user.toString(), inline: true })
    .setFooter({ text: "Avero Creator Boost" })
    .setTimestamp();
}

async function sendToChannel(channel, payload) {
  if (!channel || !channel.isTextBased?.() || typeof channel.send !== "function") {
    throw new TypeError("Choose a text channel where Avero can post messages.");
  }
  const permissions = channel.permissionsFor(channel.guild.members.me);
  if (!permissions?.has(["ViewChannel", "SendMessages", "EmbedLinks"])) {
    throw new RangeError("Avero needs View Channel, Send Messages and Embed Links in that channel.");
  }
  return channel.send({ ...payload, allowedMentions: { parse: [] } });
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

export async function handleCreatorReviewButton(interaction, prisma) {
  const [, action, applicationId] = interaction.customId.split("|");
  if (!["approve", "reject"].includes(action) || !applicationId) return false;
  if (!interaction.guildId) { await interaction.reply({ content: "Creator Boost reviews are only available inside a server.", flags: MessageFlags.Ephemeral }); return true; }
  const settings = await getGuildSettings(prisma, interaction.guildId);
  const reviewerRoleIds = settings.creatorBoostSettings?.reviewerRoleIds ?? [];
  if (!canReviewCreatorApplication(interaction.member, reviewerRoleIds, interaction.memberPermissions)) {
    await interaction.reply({ content: reviewerRoleIds.length ? "You need one of the configured Creator Boost reviewer roles to review applications." : "Only members with Manage Server can review Creator Boost applications until reviewer roles are configured.", flags: MessageFlags.Ephemeral }); return true;
  }
  await interaction.deferUpdate();
  const result = await decideCreatorApplication(prisma, {
    applicationId,
    guildId: interaction.guildId,
    reviewerId: interaction.user.id,
    decision: action === "approve" ? "approved" : "rejected"
  });
  if (result.status === "missing") {
    await interaction.editReply({ content: "This application could not be found.", embeds: [], components: [] });
    return true;
  }
  if (result.status === "already_decided") {
    await interaction.editReply({ content: "This application was already reviewed as **" + result.application.status + "**.", components: [] });
    return true;
  }
  const application = result.application;
  const embed = EmbedBuilder.from(interaction.message.embeds[0])
    .setColor(action === "approve" ? 0x35b779 : 0xd9534f)
    .addFields({ name: "Review", value: (action === "approve" ? "Approved" : "Not approved") + " by " + interaction.user.toString() });
  await interaction.editReply({ embeds: [embed], components: [] });
  const applicant = await interaction.client.users.fetch(application.userId).catch(() => null);
  if (applicant) {
    await applicant.send({
      content: action === "approve"
        ? "Your Avero Creator Boost application was approved! You can now use /creator submit to share YouTube and TikTok videos in the server showcase."
        : "Thanks for applying to Avero Creator Boost. Your application was not approved this time. You can contact the server staff if you'd like feedback.",
      allowedMentions: { parse: [] }
    }).catch(() => {});
  }
  return true;
}

export const creatorCommand = Object.freeze({
  data: Object.freeze({
    name: "creator",
    description: "Apply for Creator Boost or share a new creator video.",
    options: [
      { type: 1, name: "apply", description: "Send a creator application to the staff team.", options: [
        { type: 3, name: "platform", description: "Your main creator platform.", required: true, choices: [
          { name: "YouTube", value: "youtube" }, { name: "TikTok", value: "tiktok" }
        ] },
        { type: 3, name: "profile_url", description: "Link to your public creator profile.", required: true, max_length: 500 },
        { type: 3, name: "about", description: "What kind of content do you make?", required: true, max_length: 300 },
        { type: 7, name: "applications_channel", description: "Optional override for the configured staff application channel.", required: false, channel_types: [0, 5] }
      ] },
      { type: 1, name: "submit", description: "Post a new video in the creator showcase.", options: [
        { type: 3, name: "platform", description: "Where was the video published?", required: true, choices: [
          { name: "YouTube", value: "youtube" }, { name: "TikTok", value: "tiktok" }
        ] },
        { type: 3, name: "video_url", description: "Public link to your video.", required: true, max_length: 500 },
        { type: 3, name: "title", description: "Short title for the announcement.", required: true, max_length: 150 },
        { type: 7, name: "showcase_channel", description: "Optional override for the configured creator showcase channel.", required: false, channel_types: [0, 5] }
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
      { type: 1, name: "overview", description: "View Creator Boost statistics for this server." },
      { type: 1, name: "milestones", description: "List this server's Creator Boost reward milestones." },
      { type: 1, name: "revoke-reward", description: "Revoke a Creator Boost milestone reward from a member.", options: [
        { type: 6, name: "member", description: "Member whose reward should be revoked.", required: true },
        { type: 3, name: "milestone_key", description: "The milestone key configured by staff.", required: true, min_length: 2, max_length: 40 }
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
      { type: 1, name: "set-milestone", description: "Create or update a Creator Boost reward milestone.", options: [
        { type: 3, name: "key", description: "Stable key, e.g. first-10-videos.", required: true, min_length: 2, max_length: 40 },
        { type: 3, name: "name", description: "Milestone name shown to creators.", required: true, max_length: 80 },
        { type: 3, name: "metric", description: "What progress counts toward this milestone?", required: true, choices: [
          { name: "Video submissions", value: "videos" }, { name: "Attributed invites", value: "invites" }
        ] },
        { type: 4, name: "threshold", description: "Required number of videos or attributed joins.", required: true, min_value: 1, max_value: 1000000 },
        { type: 8, name: "role", description: "Optional role to grant when reached.", required: false },
        { type: 4, name: "coins", description: "Optional Avero coin reward.", required: false, min_value: 0, max_value: 100000 },
        { type: 5, name: "enabled", description: "Whether this milestone should award new rewards.", required: false }
      ] }
    ]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Creator Boost requires a database client.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!interaction.guildId) {
      await interaction.editReply({ content: "Creator Boost applications are available inside a server." });
      return;
    }
    const guildSettings = await getGuildSettings(prisma, interaction.guildId);
    const creatorSettings = guildSettings.creatorBoostSettings ?? {};
    const action = interaction.options.getSubcommand();
    if (creatorSettings.enabled === false && action !== "disconnect" && action !== "privacy" && action !== "dashboard" && action !== "leaderboard" && action !== "milestones" && action !== "overview") { await interaction.editReply({ content: "Creator Boost is currently paused by this server’s admins." }); return; }
    if (action === "dashboard") {
      await processCreatorMilestoneRewards(interaction.guild, prisma, interaction.user.id);
      const stats = await getCreatorDashboard(prisma, interaction.guildId, interaction.user.id);
      const platformCounts = Object.entries(stats.videosByPlatform).map(([name, count]) => (name === "youtube" ? "YouTube" : "TikTok") + ": **" + count + "**").join(" · ") || "No videos yet";
      const inviteTrackingLabel = process.env.CREATOR_INVITE_ATTRIBUTION_ENABLED !== "true" ? "Server disabled" : !stats.approved ? "Not active" : stats.inviteTrackingOptOut ? "Off" : "On";
      const progress = stats.milestones.map((item) => (item.reached ? "✓ " : "• ") + item.name + " — " + item.current + "/" + item.threshold + " " + item.metric).join("\n") || "No milestones configured by this server.";
      const rewardText = stats.rewards.length ? stats.rewards.map((item) => "**" + item.milestoneName + "** · " + (item.revokedAt ? "Revoked" : "Earned") + (item.coins ? " · " + item.coins + " coins" : " · role reward")).join("\n") : "No rewards earned yet.";
      const embed = new EmbedBuilder().setColor(0x8b7cff).setTitle("Your Creator Boost dashboard · all time")
        .setDescription(stats.approved ? "Creator status: **Approved**" : "Creator status: **Not approved yet**")
        .addFields(
          { name: "Video submissions", value: "**" + stats.videoCount + "**\n" + platformCounts, inline: true },
          { name: "Attributed invites", value: "**" + stats.inviteCount + "**\nTracking: " + inviteTrackingLabel, inline: true },
          { name: "Platform views", value: "**" + stats.views.toString() + "** views\n" + stats.likes + " likes · " + stats.comments + " comments", inline: true },
          { name: "Milestone progress", value: progress.slice(0, 1024) },
          { name: "Rewards", value: rewardText.slice(0, 1024) }
        );
      await interaction.editReply({ embeds: [embed] });
      return;
    }
    if (action === "leaderboard") {
      const metric = interaction.options.getString("metric");
      const period = interaction.options.getString("period") ?? "all_time";
      const days = period === "7_days" ? 7 : period === "30_days" ? 30 : null;
      const since = days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null;
      const rows = await getCreatorLeaderboard(prisma, interaction.guildId, metric, 10, since);
      const description = rows.length ? rows.map((row, index) => "**" + (index + 1) + ".** <@" + row.userId + "> — " + row.score + (metric === "videos" ? " videos" : metric === "invites" ? " invites" : " views")).join("\n") : "No Creator Boost activity has been recorded yet.";
      await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x8b7cff).setTitle(metric === "videos" ? "Creator video leaderboard" : metric === "invites" ? "Creator invite leaderboard" : "Creator views leaderboard").setDescription("Period: **" + (period === "7_days" ? "Last 7 days" : period === "30_days" ? "Last 30 days" : "All time") + "**\n" + description)] });
      return;
    }
    if (action === "overview") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) { await interaction.editReply({ content: "Manage Server is required to view the Creator Boost staff overview." }); return; }
      const [approved, pending, videos, invites, connections, milestones] = await Promise.all([
        prisma.creatorApplication.count({ where: { guildId: interaction.guildId, status: "approved" } }),
        prisma.creatorApplication.count({ where: { guildId: interaction.guildId, status: "pending" } }),
        prisma.creatorVideo.count({ where: { guildId: interaction.guildId } }),
        prisma.creatorInviteAttribution.count({ where: { guildId: interaction.guildId } }),
        prisma.creatorPlatformConnection.count({ where: { guildId: interaction.guildId, enabled: true } }),
        prisma.creatorRewardMilestone.count({ where: { guildId: interaction.guildId, enabled: true } })
      ]);
      await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x8b7cff).setTitle("Creator Boost · server overview").addFields(
        { name: "Creators", value: "**" + approved + "** approved\n**" + pending + "** pending", inline: true },
        { name: "Activity", value: "**" + videos + "** videos\n**" + invites + "** attributed invites", inline: true },
        { name: "Automation", value: "**" + connections + "** connected accounts\n**" + milestones + "** active milestones", inline: true }
      )] });
      return;
    }
    if (action === "milestones") {
      const milestones = await listCreatorRewardMilestones(prisma, interaction.guildId);
      const description = milestones.length ? milestones.map((item) => "**" + item.name + "** · " + item.threshold + " " + item.metric + " · " + (item.enabled ? "Enabled" : "Paused") + " · " + (item.roleId ? "<@&" + item.roleId + ">" : "") + (item.coins ? " · " + item.coins + " coins" : "")).join("\n") : "No milestones configured. A server manager can create one with /creator set-milestone.";
      await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x8b7cff).setTitle("Creator Boost milestones").setDescription(description.slice(0, 4000))] });
      return;
    }
    if (action === "revoke-reward") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.editReply({ content: "Manage Server is required to revoke Creator Boost rewards." });
        return;
      }
      const target = interaction.options.getUser("member");
      const milestoneKey = interaction.options.getString("milestone_key").trim().toLowerCase();
      const result = await revokeCreatorMilestone(prisma, {
        guildId: interaction.guildId, userId: target.id, milestoneKey, reviewerId: interaction.user.id
      });
      if (!result.revoked) {
        const message = result.reason === "missing_milestone" ? "That milestone key does not exist."
          : result.reason === "missing_grant" ? "That member has not earned this milestone."
          : "That reward was already revoked.";
        await interaction.editReply({ content: message });
        return;
      }
      await processCreatorMilestoneRewards(interaction.guild, prisma, target.id);
      await interaction.editReply({ content: "Revoked **" + milestoneKey + "** from <@" + target.id + ">. " + result.coinsReversed + " unspent coins were reversed." + (result.coinsNotRecovered ? " " + result.coinsNotRecovered + " coins could not be recovered because they were already spent." : "") });
      return;
    }
    if (action === "privacy") {
      const trackInvites = interaction.options.getBoolean("track_invites");
      const result = await setCreatorInviteTrackingOptOut(prisma, interaction.guildId, interaction.user.id, !trackInvites);
      if (!result.updated) {
        await interaction.editReply({ content: "Invite tracking preferences are available after your Creator Boost application is approved." });
      } else {
        await interaction.editReply({ content: trackInvites
          ? "Invite attribution is enabled. New qualifying joins can count toward your Creator Boost stats and milestones."
          : "Invite attribution is disabled. Avero deleted your previously stored invite-attribution records. Previously earned rewards remain unless staff revoke them; video submissions and platform metrics are unchanged." });
      }
      return;
    }
    if (action === "connect") {
      if (!await isApprovedCreator(prisma, interaction.guildId, interaction.user.id)) {
        await interaction.editReply({ content: "Your Creator Boost application must be approved before connecting an automatic upload source." });
        return;
      }
      const platform = interaction.options.getString("platform");
      const state = randomBytes(32).toString("base64url");
      const authorizationUrl = creatorAuthorizationUrl(platform, state);
      await createCreatorOAuthState(prisma, {
        state, guildId: interaction.guildId, userId: interaction.user.id, platform,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000)
      });
      await interaction.editReply({ content: "Connect your " + (platform === "youtube" ? "YouTube" : "TikTok") + " account using this official authorization link. The link expires in 10 minutes.\n" + authorizationUrl });
      return;
    }
    if (action === "disconnect") {
      const platform = interaction.options.getString("platform");
      const result = await revokeCreatorPlatformConnection(prisma, interaction.guildId, interaction.user.id, platform);
      await interaction.editReply({ content: !result
        ? "No connected " + platform + " account was found."
        : result.revoked
          ? "Your " + (platform === "youtube" ? "YouTube" : "TikTok") + " connection was revoked and its stored credentials were deleted."
          : "Your stored " + platform + " credentials were deleted, but Avero could not confirm remote token revocation. Remove Avero from the platform's connected-app settings as well." });
      return;
    }
    if (action === "set-milestone") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) { await interaction.editReply({ content: "Manage Server is required to configure Creator Boost rewards." }); return; }
      const role = interaction.options.getRole("role");
      const coinsOption = interaction.options.getInteger("coins");
      const enabled = interaction.options.getBoolean("enabled") ?? true;
      const key = interaction.options.getString("key").trim().toLowerCase();
      const existing = await prisma.creatorRewardMilestone.findUnique({ where: { guildId_key: { guildId: interaction.guildId, key } } });
      const roleId = role?.id ?? (!enabled ? existing?.roleId ?? null : null);
      const coins = coinsOption ?? (!enabled ? existing?.coins ?? 0 : 0);
      if (!roleId && coins < 1) { await interaction.editReply({ content: "Choose a reward role, a coin amount, or disable an existing milestone." }); return; }
      if (role && (role.managed || role.id === interaction.guildId || role.position >= interaction.guild.members.me.roles.highest.position)) { await interaction.editReply({ content: "Avero must be able to manage the selected reward role. Move it below Avero's highest role and try again." }); return; }
      const saved = await saveCreatorRewardMilestone(prisma, interaction.guildId, {
        key,
        name: interaction.options.getString("name").trim(),
        metric: interaction.options.getString("metric"),
        threshold: interaction.options.getInteger("threshold"),
        roleId, coins, enabled
      });
      await interaction.editReply({ content: "Saved milestone **" + saved.name + "**. It will be awarded once a creator reaches " + saved.threshold + " " + saved.metric + "." });
      return;
    }
    const platform = interaction.options.getString("platform");
    if (action === "apply") {
      const profileUrl = interaction.options.getString("profile_url")?.trim();
      if (!validateCreatorUrl(profileUrl, platform)) {
        await interaction.editReply({ content: "That profile link doesn't match the selected platform. Use a public HTTPS YouTube or TikTok profile link." });
        return;
      }
      const channel = interaction.options.getChannel("applications_channel") ?? (creatorSettings.applicationChannelId ? await interaction.guild.channels.fetch(creatorSettings.applicationChannelId).catch(() => null) : null);
      if (!channel) { await interaction.editReply({ content: "No application channel is configured. Set one in /config → Creator Boost settings, or choose a channel in /creator apply." }); return; }
      if (!channel || channel.permissionsFor(interaction.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false) {
        await interaction.editReply({ content: "Choose a private staff applications channel so your application is not posted publicly." });
        return;
      }
      const about = interaction.options.getString("about").trim();
      const saved = await createCreatorApplication(prisma, {
        guildId: interaction.guildId, userId: interaction.user.id, platform, profileUrl, about
      });
      if (!saved.created) {
        await interaction.editReply({ content: saved.application.status === "approved"
          ? "You're already an approved Creator Boost member. Use /creator submit to share a video."
          : "You already have a pending Creator Boost application. Staff will review it soon." });
        return;
      }
      const embed = creatorEmbed(
        interaction,
        "New creator application",
        "A member has applied to join Creator Boost. Staff can review their public profile and content before approving them.",
        0x8b7cff
      ).addFields(
        { name: "Platform", value: platform === "youtube" ? "YouTube" : "TikTok", inline: true },
        { name: "Profile", value: profileUrl },
        { name: "About their content", value: about },
        { name: "Application ID", value: "`" + saved.application.id + "`" }
      );
      const controls = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("avero-creator|approve|" + saved.application.id).setLabel("Approve creator").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("avero-creator|reject|" + saved.application.id).setLabel("Reject").setStyle(ButtonStyle.Danger)
      );
      let applicationMessage;
      try {
        applicationMessage = await sendToChannel(channel, { embeds: [embed], components: [controls] });
        await setCreatorApplicationMessage(prisma, saved.application.id, channel.id, applicationMessage.id);
      } catch {
        if (applicationMessage) await applicationMessage.delete().catch(() => {});
        await deletePendingCreatorApplication(prisma, saved.application.id).catch(() => {});
        await interaction.editReply({ content: "Avero couldn't deliver your application to the staff channel, so it wasn't kept as pending. Check the channel permissions and try /creator apply again." });
        return;
      }
      await interaction.editReply({ content: "Your application was saved and sent to the staff team in " + channel.toString() + ". You'll receive a DM when it's reviewed." });
      return;
    }
    if (action === "submit") {
      const videoUrl = interaction.options.getString("video_url")?.trim();
      if (!validateCreatorUrl(videoUrl, platform)) {
        await interaction.editReply({ content: "That video link doesn't match the selected platform. Use a public HTTPS YouTube or TikTok video link." });
        return;
      }
      if (!await isApprovedCreator(prisma, interaction.guildId, interaction.user.id)) {
        await interaction.editReply({ content: "Video submissions are available after staff approve your Creator Boost application. Use /creator apply to get started." });
        return;
      }
      const title = interaction.options.getString("title").trim();
      const channel = interaction.options.getChannel("showcase_channel") ?? (creatorSettings.showcaseChannelId ? await interaction.guild.channels.fetch(creatorSettings.showcaseChannelId).catch(() => null) : null);
      if (!channel) { await interaction.editReply({ content: "No showcase channel is configured. Set one in /config → Creator Boost settings, or choose a channel in /creator submit." }); return; }
      const embed = creatorEmbed(
        interaction,
        title,
        "A new Creator Boost video is live. Check it out and support the creator!",
        platform === "youtube" ? 0xff3333 : 0x111111
      ).addFields(
        { name: "Platform", value: platform === "youtube" ? "YouTube" : "TikTok", inline: true },
        { name: "Watch", value: "[Open video](" + videoUrl + ")" }
      );
      const message = await sendToChannel(channel, { embeds: [embed] });
      try {
        await recordCreatorVideo(prisma, {
          guildId: interaction.guildId, userId: interaction.user.id, platform,
          videoUrl, title, channelId: channel.id, messageId: message.id
        });
      } catch (error) {
        await message.delete().catch(() => {});
        if (error?.code === "P2002") {
          await interaction.editReply({ content: "That video has already been submitted to this server's Creator Boost showcase." });
          return;
        }
        throw error;
      }
      await processCreatorMilestoneRewards(interaction.guild, prisma, interaction.user.id);
      await interaction.editReply({ content: "Your video was shared in " + channel.toString() + " and added to your Creator Boost submission history." });
      return;
    }
    await interaction.editReply({ content: "Choose Apply or Submit." });
  }
});
