import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits } from "discord.js";
import {
  createCreatorApplication, decideCreatorApplication, isApprovedCreator,
  recordCreatorVideo, setCreatorApplicationMessage
} from "../../db/creator-repository.js";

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

export async function handleCreatorReviewButton(interaction, prisma) {
  const [, action, applicationId] = interaction.customId.split("|");
  if (!["approve", "reject"].includes(action) || !applicationId) return false;
  if (!interaction.guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: "Only members with Manage Server can review Creator Boost applications.", flags: MessageFlags.Ephemeral });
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
        { type: 7, name: "applications_channel", description: "Staff-only channel for applications.", required: true, channel_types: [0, 5] }
      ] },
      { type: 1, name: "submit", description: "Post a new video in the creator showcase.", options: [
        { type: 3, name: "platform", description: "Where was the video published?", required: true, choices: [
          { name: "YouTube", value: "youtube" }, { name: "TikTok", value: "tiktok" }
        ] },
        { type: 3, name: "video_url", description: "Public link to your video.", required: true, max_length: 500 },
        { type: 3, name: "title", description: "Short title for the announcement.", required: true, max_length: 150 },
        { type: 7, name: "showcase_channel", description: "Channel where the video should be shared.", required: true, channel_types: [0, 5] }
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
    const action = interaction.options.getSubcommand();
    const platform = interaction.options.getString("platform");
    if (action === "apply") {
      const profileUrl = interaction.options.getString("profile_url")?.trim();
      if (!validateCreatorUrl(profileUrl, platform)) {
        await interaction.editReply({ content: "That profile link doesn't match the selected platform. Use a public HTTPS YouTube or TikTok profile link." });
        return;
      }
      const channel = interaction.options.getChannel("applications_channel");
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
      try {
        const message = await sendToChannel(channel, { embeds: [embed], components: [controls] });
        await setCreatorApplicationMessage(prisma, saved.application.id, channel.id, message.id);
      } catch (error) {
        await interaction.editReply({ content: "Your application was saved, but Avero couldn't post it to the staff channel. Ask a server admin to check the channel permissions and review the application ID: " + saved.application.id });
        throw error;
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
      const channel = interaction.options.getChannel("showcase_channel");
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
      await interaction.editReply({ content: "Your video was shared in " + channel.toString() + " and added to your Creator Boost submission history." });
      return;
    }
    await interaction.editReply({ content: "Choose Apply or Submit." });
  }
});
