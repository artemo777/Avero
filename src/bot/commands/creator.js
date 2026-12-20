import { EmbedBuilder, MessageFlags, PermissionFlagsBits } from "discord.js";

const PLATFORM_HOSTS = Object.freeze({
  youtube: new Set(["youtube.com", "www.youtube.com", "youtu.be", "m.youtube.com"]),
  tiktok: new Set(["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"])
});

export function validateCreatorUrl(value, platform) {
  if (typeof value !== "string" || value.length > 500) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const hosts = PLATFORM_HOSTS[platform];
  return Boolean(hosts?.has(url.hostname.toLowerCase()));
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
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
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
      const embed = creatorEmbed(
        interaction,
        "New creator application",
        "A member has applied to join Creator Boost. Staff can review their public profile and content before approving them.",
        0x8b7cff
      ).addFields(
        { name: "Platform", value: platform === "youtube" ? "YouTube" : "TikTok", inline: true },
        { name: "Profile", value: profileUrl },
        { name: "About their content", value: about }
      );
      await sendToChannel(channel, { embeds: [embed] });
      await interaction.editReply({ content: "Your creator application was sent to " + channel.toString() + ". Staff will review it before you are featured." });
      return;
    }
    if (action === "submit") {
      const videoUrl = interaction.options.getString("video_url")?.trim();
      if (!validateCreatorUrl(videoUrl, platform)) {
        await interaction.editReply({ content: "That video link doesn't match the selected platform. Use a public HTTPS YouTube or TikTok video link." });
        return;
      }
      const title = interaction.options.getString("title").trim();
      const channel = interaction.options.getChannel("showcase_channel");
      const embed = creatorEmbed(
        interaction,
        title,
        "A new creator video is live. Check it out and support the creator!",
        platform === "youtube" ? 0xff3333 : 0x111111
      ).addFields(
        { name: "Platform", value: platform === "youtube" ? "YouTube" : "TikTok", inline: true },
        { name: "Watch", value: "[Open video](" + videoUrl + ")" }
      );
      await sendToChannel(channel, { embeds: [embed] });
      await interaction.editReply({ content: "Your video was shared in " + channel.toString() + "." });
      return;
    }
    await interaction.editReply({ content: "Choose Apply or Submit." });
  }
});
