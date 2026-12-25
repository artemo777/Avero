import {
  ButtonStyle, LabelBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle
} from "discord.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import {
  giveReputation, getReputationSummary, getReputationHistory, resolveReputationDailyLimit
} from "../../db/reputation-repository.js";
import { getServerEmoji } from "../../../averoui/server-emojis.js";
import { getGuildSettings } from "../../db/guild-settings-repository.js";
import { isAveroCommandAllowed } from "../command-permissions.js";

const fmt = (value) => Number(value ?? 0).toLocaleString("en-US");
function reputationLimitMessage(result) {
  const retryAt = Math.floor((result.retryAt ?? new Date(Date.now() + 2000)).getTime() / 1000);
  if (result.code === "RETRY") return "Your reputation vote is being processed. Please try again <t:" + retryAt + ":R>.";
  return "You've used all " + (result.limit ?? 3) + " reputation votes for today. Your allowance resets <t:" + retryAt + ":R>.";
}
const repId = (action, targetId = "") => ["avero-rep", action, targetId].filter(Boolean).join("|");
const repEmoji = (purpose, fallback) => getServerEmoji(purpose, fallback);
const repButtonEmoji = (purpose, fallback) => {
  const value = repEmoji(purpose, fallback);
  const match = value.match(/^<a?:([a-zA-Z0-9_]+):(\d+)>$/);
  return match
    ? { id: match[2], name: match[1], animated: value.startsWith("<a:") }
    : { name: value };
};

function profilePayload(target, summary, note = "") {
  const net = Number(summary.net ?? 0);
  const score = (net > 0 ? "+" : "") + fmt(net);
  return {
    ...gamePayload(createGamePanel({
      title: (target.globalName ?? target.username) + "'s reputation",
      eyebrow: "MEMBER / REPUTATION",
      description: "<@" + target.id + "> · " + (net > 0 ? "Positive standing" : net < 0 ? "Needs improvement" : "Neutral standing") +
        (note ? "\n" + note : ""),
      sections: [
        "**" + score + "** net reputation",
        "Positive · **" + fmt(summary.positive) + "**  /  Negative · **" + fmt(summary.negative) + "**  /  Total · **" + fmt(summary.total) + "**"
      ],
      buttons: [
        { customId: repId("give", target.id), label: "Give positive", style: ButtonStyle.Secondary },
        { customId: repId("negative", target.id), label: "Give negative", style: ButtonStyle.Secondary },
        { customId: repId("history", target.id), label: "History", style: ButtonStyle.Secondary }
      ],
      footer: "SERVER-SCOPED · 3 VOTES PER UTC DAY BY DEFAULT"
    })),
    allowedMentions: { parse: [] }
  };
}

function historyPayload(target, history) {
  const sections = history.length
    ? history.slice(0, 10).map((vote, index) => {
      const timestamp = Math.floor(vote.createdAt.getTime() / 1000);
      return (vote.value > 0 ? "**+1 Positive**" : "**−1 Negative**") + " · " + (index + 1) +
        "\nFrom <@" + vote.giverId + ">" +
        (vote.reason ? "\n" + vote.reason : "") +
        "\n<t:" + timestamp + ":f> · <t:" + timestamp + ":R>";
    })
    : ["No reputation activity has been recorded for this member yet."];
  return {
    ...gamePayload(createGamePanel({
      title: (target.globalName ?? target.username) + " · Reputation history",
      eyebrow: "MEMBER / ACTIVITY",
      description: "<@" + target.id + "> · Recent reputation votes in this server.",
      sections,
      buttons: [{ customId: repId("profile", target.id), label: "Back to profile", style: ButtonStyle.Secondary }],
      footer: "LATEST " + Math.min(history.length, 10) + " · UP TO 25 RECORDED VOTES"
    })),
    allowedMentions: { parse: [] }
  };
}

function reputationConfirmation(giver, target, value, reason = null) {
  const positive = value > 0;
  return {
    ...gamePayload(createGamePanel({
      title: positive ? "Reputation awarded" : "Reputation recorded",
      eyebrow: "AVERO / REPUTATION",
      description: (positive ? "A positive point was awarded to " : "A negative point was recorded for ") +
        "<@" + target.id + ">." +
        (reason ? "\nReason · " + reason : "") +
        "\nGiven by <@" + giver.id + ">.",
      footer: "SERVER-SCOPED · DAILY VOTE LIMITS APPLY"
    })),
    allowedMentions: { parse: [] }
  };
}

async function resolveUser(interaction, userId) {
  if (userId === interaction.user.id) return interaction.user;
  return interaction.guild.members.fetch(userId).then((member) => member.user);
}

async function getTargetUser(interaction, optionName = "member") {
  const selected = interaction.options.getUser(optionName);
  const rawId = interaction.options.getString("user_id")?.trim();
  if (selected && rawId) throw new TypeError("Choose either a member or a user ID, not both.");
  const id = selected?.id ?? rawId;
  if (!id) return interaction.user;
  if (!/^[0-9]{15,22}$/.test(id)) throw new TypeError("Enter a valid Discord user ID (15–22 digits).");
  const user = await interaction.client.users.fetch(id).catch(() => null);
  if (!user) throw new RangeError("I couldn’t find a Discord account with that ID.");
  return user;
}

function reputationConfirmation(giver, target, value, reason = null) {
  const positive = value > 0;
  return { embeds: [new EmbedBuilder().setColor(positive ? 0x38b779 : 0xc65c67)
    .setAuthor({ name: "AVERO  /  REPUTATION UPDATE" })
    .setTitle(positive ? "Positive reputation awarded" : "Negative reputation recorded")
    .setDescription((positive ? "A positive reputation point has been awarded to " : "A negative reputation point has been recorded for ") + target + ".")
    .addFields(
      { name: "Given by", value: giver.toString(), inline: true },
      { name: "Recipient", value: target.toString(), inline: true },
      ...(reason ? [{ name: "Reason", value: reason }] : [])
    )
    .setFooter({ text: "Avero Reputation • Daily vote limits apply" })],
    allowedMentions: { users: [target.id] }
  };
}

async function showProfile(interaction, prisma, user) {
  const summary = await getReputationSummary(prisma, interaction.guildId, user.id);
  await interaction.editReply(profilePayload(user, summary));
}

export const reputationCommand = Object.freeze({
  data: Object.freeze({
    name: "rep",
    description: "Give, view, and explore server reputation.",
    options: [
      { type: 1, name: "profile", description: "View a member's reputation.", options: [
        { type: 6, name: "member", description: "Member to inspect.", required: false },
        { type: 3, name: "user_id", description: "Or enter the member Discord ID.", required: false }
      ] },
      { type: 1, name: "give", description: "Give positive or negative reputation.", options: [
        { type: 3, name: "type", description: "Choose positive or negative reputation.", required: true, choices: [
          { name: "Positive (+1)", value: "positive" }, { name: "Negative (−1)", value: "negative" }
        ] },
        { type: 6, name: "member", description: "Member receiving reputation.", required: false },
        { type: 3, name: "user_id", description: "Or enter the recipient Discord ID.", required: false },
        { type: 3, name: "reason", description: "Required for negative reputation; keep it respectful.", required: false, max_length: 180 }
      ] },
      { type: 1, name: "history", description: "View a member's recent reputation activity.", options: [
        { type: 6, name: "member", description: "Member to inspect.", required: false },
        { type: 3, name: "user_id", description: "Or enter the member Discord ID.", required: false }
      ] },
    ]
  }),
  async execute(interaction, { prisma, settings = {} } = {}) {
    if (!prisma) throw new Error("Reputation requires a database connection.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Reputation is available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const action = interaction.options.getSubcommand();
    // /rep give is private; profile and history remain public. The dispatcher
    // also acknowledges these before its guild-settings lookup, so this is
    // idempotent when invoked through the live bot.
    await interaction.deferReply({ flags: action === "give" ? MessageFlags.Ephemeral : undefined });
    if (action === "profile") {
      const target = await getTargetUser(interaction);
      if (target.id !== interaction.user.id && !await interaction.guild.members.fetch(target.id).catch(() => null)) {
        await interaction.editReply({ content: "That account is not a member of this server." });
        return;
      }
      await showProfile(interaction, prisma, target);
      return;
    }
    if (action === "give") {
      let target;
      try {
        target = await getTargetUser(interaction);
      } catch (error) {
        if (error instanceof RangeError || error instanceof TypeError) {
          await interaction.editReply({ content: error.message });
          return;
        }
        throw error;
      }
      const targetMember = await interaction.guild.members.fetch(target.id).catch(() => null);
      if (!targetMember) {
        await interaction.editReply({ content: "That account is not a member of this server." });
        return;
      }
      if (targetMember.user.bot) {
        await interaction.editReply({ content: "Bots cannot receive reputation." });
        return;
      }
      const type = interaction.options.getString("type");
      const value = type === "positive" ? 1 : -1;
      let result;
      try {
        result = await giveReputation(prisma, {
          guildId: interaction.guildId, giverId: interaction.user.id, receiverId: target.id,
          value, reason: interaction.options.getString("reason"),
          dailyLimit: resolveReputationDailyLimit(settings, interaction.member, interaction.user.id)
        });
      } catch (error) {
        if (error instanceof RangeError || error instanceof TypeError) {
          await interaction.editReply({ content: error.message });
          return;
        }
        throw error;
      }
      if (!result.ok) {
        await interaction.editReply({ content: reputationLimitMessage(result) });
        return;
      }
      await interaction.editReply(reputationConfirmation(interaction.user, target, value, interaction.options.getString("reason")));
      return;
    }
    if (action === "history") {
      const target = await getTargetUser(interaction);
      await interaction.editReply(historyPayload(target, await getReputationHistory(prisma, interaction.guildId, target.id)));
      return;
    }
  }
});

export async function handleReputationPrefix(message, prisma) {
  if (!message.guildId || message.author.bot || message.webhookId) return false;
  const match = String(message.content ?? "").trim().match(/^([+-])rep\s+(?:<@!?(\d{15,22})>|(\d{15,22}))(?:\s+([\s\S]+))?$/i);
  if (!match) {
    if (/^[+-]rep\b/i.test(String(message.content ?? "").trim())) {
      await message.reply({ content: "Use `+rep @member` or `+rep USER_ID`; for negative reputation, add a short respectful reason.", allowedMentions: { parse: [] } });
      return true;
    }
    return false;
  }
  const value = match[1] === "+" ? 1 : -1;
  const receiverId = match[2] ?? match[3];
  const reason = match[4]?.trim() ?? "";
  try {
    const member = await message.guild.members.fetch(receiverId);
    if (member.user.bot) throw new RangeError("Bots cannot receive reputation.");
    const settings = await getGuildSettings(prisma, message.guildId);
    if (!isAveroCommandAllowed(settings, message.member, "rep", message.guild.ownerId)) {
      await message.reply({ content: "You do not have permission to use this Avero command. Ask a server administrator to review Roles & Permissions in /config.", allowedMentions: { parse: [] } });
      return true;
    }
    const result = await giveReputation(prisma, {
      guildId: message.guildId, giverId: message.author.id, receiverId: member.id, value, reason,
      dailyLimit: resolveReputationDailyLimit(settings, message.member, message.author.id)
    });
    if (!result.ok) {
      await message.reply({ content: reputationLimitMessage(result), allowedMentions: { parse: [] } });
      return true;
    }
    await message.reply({
      content: (value > 0 ? repEmoji("reputation-positive", "👍") + " " : repEmoji("reputation-negative", "👎") + " ") + message.author + " gave " + (value > 0 ? "positive" : "negative") +
        " reputation to " + member + "." + (value < 0 ? "\nReason: " + reason : ""),
      allowedMentions: { parse: [] }
    });
  } catch (error) {
    const content = error instanceof RangeError || error instanceof TypeError
      ? error.message
      : "I couldn't find that server member or save the reputation vote.";
    await message.reply({ content, allowedMentions: { parse: [] } }).catch(() => {});
  }
  return true;
}

export async function handleReputationComponent(interaction, prisma) {
  const [, action, targetId] = interaction.customId.split("|");
  if (action === "negative") {
    const input = new TextInputBuilder().setCustomId("reason")
      .setStyle(TextInputStyle.Paragraph).setRequired(true).setMinLength(3).setMaxLength(180)
      .setPlaceholder("Keep it factual and respectful.");
    const modal = new ModalBuilder().setCustomId(repId("negative-submit", targetId)).setTitle("Give negative reputation")
      .addLabelComponents(new LabelBuilder().setLabel("Why give negative reputation?").setTextInputComponent(input));
    await interaction.showModal(modal);
    return;
  }
  if (action === "negative-submit") return;
  if (action === "give") {
    const targetMember = await interaction.guild.members.fetch(targetId);
    if (targetMember.user.bot) {
      await interaction.reply({ content: "Bots cannot receive reputation.", flags: MessageFlags.Ephemeral });
      return;
    }
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const result = await giveReputation(prisma, {
      guildId: interaction.guildId, giverId: interaction.user.id, receiverId: targetId, value: 1,
      dailyLimit: resolveReputationDailyLimit(settings, interaction.member, interaction.user.id)
    });
    if (!result.ok) {
      await interaction.reply({ content: reputationLimitMessage(result), flags: MessageFlags.Ephemeral });
      return;
    }
    const target = await resolveUser(interaction, targetId);
    await interaction.update(profilePayload(target, await getReputationSummary(prisma, interaction.guildId, targetId), repEmoji("reputation-positive", "👍") + " Your positive reputation was recorded."));
    return;
  }
  if (action === "profile") {
    const target = targetId ? await resolveUser(interaction, targetId) : interaction.user;
    await interaction.update(profilePayload(target, await getReputationSummary(prisma, interaction.guildId, target.id)));
    return;
  }
  if (action === "history") {
    const target = await resolveUser(interaction, targetId);
    await interaction.update(historyPayload(target, await getReputationHistory(prisma, interaction.guildId, targetId)));
    return;
  }
}

export async function handleReputationModal(interaction, prisma) {
  const [, action, targetId] = interaction.customId.split("|");
  if (action !== "negative-submit") return false;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reason = interaction.fields.getTextInputValue("reason");
  const targetMember = await interaction.guild.members.fetch(targetId);
  if (targetMember.user.bot) {
    await interaction.editReply({ content: "Bots cannot receive reputation." });
    return true;
  }
  const settings = await getGuildSettings(prisma, interaction.guildId);
  const result = await giveReputation(prisma, {
    guildId: interaction.guildId, giverId: interaction.user.id, receiverId: targetId, value: -1, reason,
    dailyLimit: resolveReputationDailyLimit(settings, interaction.member, interaction.user.id)
  });
  if (!result.ok) {
    await interaction.editReply({ content: reputationLimitMessage(result) });
    return true;
  }
  const target = await resolveUser(interaction, targetId);
  await interaction.editReply({
    content: repEmoji("reputation-negative", "👎") + " Negative reputation recorded for " + target + ". Reason: " + reason,
    allowedMentions: { users: [targetId] }
  });
  return true;
}
