import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, LabelBuilder, MessageFlags,
  ModalBuilder, TextInputBuilder, TextInputStyle
} from "discord.js";
import { createPanel, THEME, escapeMarkdown, getServerEmoji } from "../../averoui/index.js";
import {
  closeCreatorConversation, getOpenCreatorConversationByThread,
  getCreatorApplication, listOpenCreatorConversationsForUser
} from "../db/creator-repository.js";
import { getGuildSettings } from "../db/guild-settings-repository.js";

function conversationNotice(title, description, accentColor = THEME.colors.primary) {
  return {
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    components: [createPanel({
      eyebrow: getServerEmoji("brand-mark-svg", "⚡") + "  AVERO / CREATOR BOOST",
      title,
      description,
      accentColor,
      footer: "Avero · Creator Boost"
    })]
  };
}

function conversationDmPanel(application, guildName, description = "The Creator Boost staff team would like to ask a few follow-up questions about your application. Reply here and your message will be delivered to the private staff conversation.") {
  const panel = createPanel({
    eyebrow: "AVERO / CREATOR BOOST · PRIVATE APPLICATION CHAT",
    title: "Staff would like to chat",
    description,
    sections: [
      "**Server** · " + escapeMarkdown(guildName),
      "**Application** · `" + application.id + "`",
      "Only the applicant and authorized Creator Boost staff can participate. Your replies are forwarded to the staff conversation."
    ],
    accentColor: THEME.colors.primary,
    footer: "Avero · Creator Boost"
  });
  panel.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("avero-creator-dm|reply|" + application.id)
      .setLabel("Reply to staff")
      .setStyle(ButtonStyle.Primary)
  ));
  return panel;
}

export async function startCreatorConversation(interaction, prisma, application) {
  const guild = interaction.guild;
  const channel = interaction.channel;
  if (!guild || channel?.type !== ChannelType.GuildText || !channel?.threads?.create) throw new TypeError("Creator Boost conversations require a standard server text channel.");
  const botMember = guild.members.me ?? await guild.members.fetchMe();
  const permissions = channel.permissionsFor(botMember);
  const required = ["ViewChannel", "SendMessages", "CreatePrivateThreads", "SendMessagesInThreads", "ManageThreads"];
  if (!permissions?.has(required)) {
    throw new RangeError("Avero needs View Channel, Send Messages, Create Private Threads, Send Messages in Threads, and Manage Threads in the applications channel.");
  }

  let thread = application.conversationStatus === "open" && application.conversationThreadId
    ? await guild.channels.fetch(application.conversationThreadId).catch(() => null)
    : null;
  let created = false;
  if (thread?.isThread?.()) {
    if (thread.archived) await thread.setArchived(false);
  } else {
    if (application.conversationStatus === "open") {
      await closeCreatorConversation(prisma, application.id, application.guildId);
    }
    thread = await channel.threads.create({
      name: ("Creator · " + application.id.slice(0, 8)).slice(0, 100),
      type: ChannelType.PrivateThread,
      invitable: false,
      autoArchiveDuration: 1440,
      reason: "Private Creator Boost application follow-up"
    });
    created = true;
    const saved = await prisma.creatorApplication.updateMany({
      where: { id: application.id, guildId: application.guildId, conversationStatus: { not: "open" } },
      data: {
        conversationThreadId: thread.id,
        conversationStatus: "open",
        conversationStartedAt: new Date(),
        conversationClosedAt: null
      }
    });
    if (!saved.count) {
      await thread.delete("Another reviewer opened this application conversation first").catch(() => {});
      const current = await getCreatorApplication(prisma, application.id, application.guildId);
      if (current?.conversationStatus === "open" && current.conversationThreadId) {
        thread = await guild.channels.fetch(current.conversationThreadId).catch(() => null);
        if (!thread) throw new Error("The existing Creator Boost conversation is unavailable. Try again.");
        if (thread.archived) await thread.setArchived(false);
        created = false;
      } else {
        throw new Error("Avero couldn't open this application conversation. Please try again.");
      }
    }
  }

  try {
    await thread.members.add(interaction.user.id);
    if (created) {
      const introduction = createPanel({
        eyebrow: "AVERO / CREATOR BOOST · PRIVATE STAFF CHAT",
        title: "Application conversation",
        description: "Messages from this private thread are delivered to the applicant by DM. Applicant replies appear here.",
        sections: ["Only configured reviewers can message the applicant.", "Never request passwords, login codes or other sensitive account information."],
        accentColor: THEME.colors.primary,
        footer: "Private staff conversation · use Close when finished"
      });
      introduction.addActionRowComponents(new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("avero-creator|close|" + application.id)
          .setLabel("Close conversation")
          .setStyle(ButtonStyle.Secondary)
      ));
      await thread.send({
        flags: MessageFlags.IsComponentsV2,
        components: [introduction],
        allowedMentions: { parse: [] }
      });
    }
    const applicant = await interaction.client.users.fetch(application.userId);
    await applicant.send({
      flags: MessageFlags.IsComponentsV2,
      components: [conversationDmPanel(application, guild.name)],
      allowedMentions: { parse: [] }
    });
  } catch (error) {
    if (created) {
      await closeCreatorConversation(prisma, application.id, application.guildId).catch(() => {});
      await thread.delete("Creator Boost conversation setup failed").catch(() => {});
    }
    if (error instanceof RangeError || error instanceof TypeError) throw error;
    throw new RangeError("Avero couldn't start the private DM conversation. Check the applicant's DM settings and the bot's thread permissions, then try again.");
  }
  return { thread, created };
}

export function showCreatorConversationReplyModal(interaction) {
  const applicationId = interaction.customId.split("|")[2];
  if (!applicationId) return false;
  const reply = new TextInputBuilder()
    .setCustomId("reply")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(1500)
    .setPlaceholder("Write your reply to the Creator Boost staff team.");
  const modal = new ModalBuilder()
    .setCustomId("avero-creator-dm-reply|" + applicationId)
    .setTitle("Reply to Creator Boost staff")
    .addLabelComponents(new LabelBuilder().setLabel("Your message").setTextInputComponent(reply));
  return interaction.showModal(modal);
}

async function sendApplicantReplyToThread(application, client, authorName, content) {
  const thread = await client.channels.fetch(application.conversationThreadId).catch(() => null);
  if (!thread?.isThread?.()) {
    return { sent: false, reason: "The staff conversation is no longer available." };
  }
  if (thread.archived) {
    try {
      await thread.setArchived(false);
    } catch {
      return { sent: false, reason: "The staff conversation could not be reopened. Ask a reviewer to reopen it." };
    }
  }
  await thread.send({
    content: "**Applicant · " + escapeMarkdown(authorName).slice(0, 80) + "**\n" + escapeMarkdown(content).slice(0, 1800),
    allowedMentions: { parse: [] }
  });
  return { sent: true };
}

export async function handleCreatorConversationReplyModal(interaction, prisma) {
  const applicationId = interaction.customId.split("|")[1];
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const application = await prisma.creatorApplication.findFirst({
    where: { id: applicationId, userId: interaction.user.id, conversationStatus: "open" }
  });
  if (!application?.conversationThreadId) {
    await interaction.editReply(conversationNotice("Conversation unavailable", "This Creator Boost conversation is closed or unavailable.", THEME.colors.muted));
    return true;
  }
  const content = interaction.fields.getTextInputValue("reply").trim();
  if (!content) {
    await interaction.editReply(conversationNotice("Message required", "Write a message before sending your reply.", THEME.colors.warning));
    return true;
  }
  const result = await sendApplicantReplyToThread(application, interaction.client, interaction.user.username, content);
  await interaction.editReply(conversationNotice(result.sent ? "Reply sent" : "Reply not delivered", result.sent ? "Your message was sent privately to the Creator Boost staff team." : result.reason, result.sent ? THEME.colors.success : THEME.colors.warning));
  return true;
}

export async function handleCreatorApplicantDM(message, prisma) {
  const content = message.content?.trim();
  if (!content) return false;
  const conversations = await listOpenCreatorConversationsForUser(prisma, message.author.id);
  if (!conversations.length) return false;
  if (conversations.length > 1) {
    await message.reply("You have more than one open Creator Boost conversation. Use the **Reply to staff** button in the DM for the application you want to answer.");
    return true;
  }
  const result = await sendApplicantReplyToThread(conversations[0], message.client, message.author.username, content);
  if (result.sent) await message.react("📨").catch(() => {});
  else await message.reply(result.reason);
  return true;
}

export async function handleCreatorStaffThreadMessage(message, prisma) {
  if (message.channel?.type !== ChannelType.PrivateThread) return false;
  const application = await getOpenCreatorConversationByThread(prisma, message.channel.id);
  if (!application) return false;
  const settings = await getGuildSettings(prisma, application.guildId);
  const reviewerRoleIds = settings.creatorBoostSettings?.reviewerRoleIds ?? [];
  const roles = message.member?.roles?.cache;
  const memberRoleIds = roles ? [...roles.keys()] : [];
  const hasReviewerRole = reviewerRoleIds.some((roleId) => memberRoleIds.includes(roleId));
  const canManageServer = message.member?.permissions?.has("ManageGuild") ?? false;
  if (reviewerRoleIds.length ? !(hasReviewerRole || canManageServer) : !canManageServer) {
    await message.reply("Only configured Creator Boost reviewers can message applicants from this private conversation.");
    return true;
  }
  const content = message.content?.trim();
  if (!content) return true;
  const applicant = await message.client.users.fetch(application.userId).catch(() => null);
  if (!applicant) {
    await message.reply("Avero couldn't find the applicant's Discord account.");
    return true;
  }
  try {
    await applicant.send({
      content: "**Creator Boost staff · " + escapeMarkdown(message.member?.displayName ?? message.author.username).slice(0, 80) + "**\n" + escapeMarkdown(content).slice(0, 1800),
      allowedMentions: { parse: [] }
    });
    await message.react("📨").catch(() => {});
  } catch {
    await message.reply("Avero couldn't deliver this message. The applicant may have DMs disabled.");
  }
  return true;
}

export async function closeCreatorConversationAndNotify(application, interaction, prisma) {
  const result = await closeCreatorConversation(prisma, application.id, application.guildId);
  if (!result.count) return false;
  const applicant = await interaction.client.users.fetch(application.userId).catch(() => null);
  await applicant?.send({
    flags: MessageFlags.IsComponentsV2,
    components: [createPanel({
      eyebrow: "AVERO / CREATOR BOOST",
      title: "Conversation closed",
      description: "The staff conversation for application " + application.id + " has been closed. Contact server staff if you need further help.",
      accentColor: THEME.colors.muted,
      footer: "Avero · Creator Boost"
    })]
  }).catch(() => {});
  return true;
}
