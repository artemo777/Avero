import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, ContainerBuilder, Events, GatewayIntentBits, MessageFlags, Partials, TextDisplayBuilder } from "discord.js";
import { createEmbed, getFlaticonEmoji, ICONS, THEME, setServerEmojis, listServerEmojis } from "../averoui/index.js";
import { createCommandMap } from "./bot/command-registry.js";
import { registerSlashCommands } from "./bot/register-slash-commands.js";
import { commands } from "./bot/commands/index.js";
import { loadBotConfig } from "./bot/config.js";
import { getPrismaClient, initializeDatabase, disconnectPrismaClient } from "./db/client.js";
import { createGamePanel, gamePayload, handleGameComponent } from "./bot/game-ui.js";
import { renderLeaderboardPage, nextLeaderboardCategory, LEADERBOARD_CATEGORIES } from "./bot/leaderboards.js";
import { getGuildSettings, warmGuildSettingsCache } from "./db/guild-settings-repository.js";
import { acknowledgeComponentUpdate, acknowledgeProfileCommand } from "./bot/interaction-ack.js";
import { handleConfigButton, handleConfigModal, handleConfigSelect, AVERO_SUPPORT_URL } from "./bot/commands/config.js";
import { handleMoneyRequestButton } from "./bot/ask-ui.js";
import { handleAutoReactionMessage } from "./bot/auto-reactions.js";
import { handleAutoResponseMessage } from "./bot/autoresponder/engine.js";
import { handleMemberMessageMilestone } from "./bot/autoresponder/milestones.js";
import { registerLiveLeaderboardEvents, startLiveLeaderboards } from "./bot/live-leaderboards.js";
import { handleAutoresponderPanelButton, handleAutoresponderPanelSelect, handleAutoresponderPanelModal, isAutoresponderPanelModalAction } from "./bot/autoresponder/panel.js";
import { handleProfileBioModal, showProfileBioModal, handleProfileAccentModal, showProfileAccentModal } from "./bot/commands/profile.js";
import { handleAveroPrefixMessage } from "./bot/prefix-router.js";
import { isAveroCommandAllowed } from "./bot/command-permissions.js";
import { handleReputationPrefix, handleReputationComponent, handleReputationModal } from "./bot/commands/reputation.js";
import { handlePetComponent } from "./bot/pet-ui.js";
import { handleCreatorApplicationModal, handleCreatorRejectionModal, handleCreatorReviewButton } from "./bot/commands/creator.js";
import { handleCreatorApplicantDM, handleCreatorStaffThreadMessage, handleCreatorConversationReplyModal, showCreatorConversationReplyModal } from "./bot/creator-conversations.js";
import { handleCreatorMemberJoin, warmCreatorInviteCache } from "./bot/creator-invites.js";
import { processCreatorMilestoneRewards } from "./bot/creator-rewards.js";
import { startCreatorUploadMonitoring } from "./bot/creator-monitor.js";
import { startCommandReminders } from "./bot/reminders.js";
import { installConsoleLogger, log } from "./bot/logger.js";
import { isButtonLikeInteraction } from "./bot/component-interactions.js";
import { hasExplicitAveroMention } from "./bot/mention-trigger.js";
import { handleBlackjackComponent } from "./bot/commands/blackjack.js";

// eCloudserv may launch this file directly via MAIN_FILE.
// Keep the bot offline during the database cutover, regardless of entrypoint.
if (process.env.AVERO_MAINTENANCE_MODE === "true") {
  console.log("[Avero] Maintenance mode enabled; Discord bot is not starting.");
  await import("./server.js");
} else {
installConsoleLogger();
const bootStartedAt = Date.now();
log.system("Avero starting", "Node", process.version);

let config;
try {
  config = loadBotConfig();
} catch (error) {
  console.error("Discord bot configuration error: " + error.message);
  process.exit(1);
}

await initializeDatabase();

const commandMap = createCommandMap(commands);
try {
  const registration = await registerSlashCommands({ config, commands, logger: log });
  log.ok("Slash-command sync verified:", registration.registeredCount, "global commands");
} catch (error) {
  console.error("Slash-command registration failed; Avero will not start with an out-of-date command list.");
  console.error(error?.message ?? error);
  process.exit(1);
}
let serverEmojiRefresh = Promise.resolve();
let stopLiveLeaderboards = null;
let stopCommandReminders = null;
let stopCreatorUploadMonitoring = null;
let guildSettingsWarmup = Promise.resolve();
const gameCommandNames = new Set(["games", "coinflip", "guess", "rps", "vault", "bj"]);
const currencyCommandNames = new Set(["ask", "balance", "daily", "work", "scavenge", "shop", "buy", "inventory", "contracts", "perks", "pet"]);
async function refreshAveroServerEmojis(client) {
  const results = await Promise.all([...client.guilds.cache.values()].map(async (guild) => {
    const emojis = await guild.emojis.fetch().catch((error) => {
      console.warn("Could not fetch custom emojis for guild " + guild.id + ":", error.message);
      return [];
    });
    return [...emojis.values()];
  }));
  const count = setServerEmojis(results.flat());
  log.ok("Emoji registry:", count, "loaded");
  return count;
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    ...(process.env.CREATOR_INVITE_ATTRIBUTION_ENABLED === "true" ? [GatewayIntentBits.GuildMembers] : [])
  ],
  partials: [Partials.Channel]
});

client.once(Events.ClientReady, async (readyClient) => {
  readyClient.user.setPresence({
    activities: [{
      name: "Avero",
      type: 0,
      state: "iℏ ∂ψ/∂t = Ĥψ"
    }],
    status: "online"
  });
  log.ok("Gateway connected", readyClient.user.tag);
  log.ok("Startup complete in", ((Date.now() - bootStartedAt) / 1000).toFixed(2) + "s", "|", commandMap.size, "commands");
  // Prime server settings while the gateway comes online so the first command does not
  // pay the cold SQLite read + default-row creation latency.
  guildSettingsWarmup = warmGuildSettingsCache(getPrismaClient(), readyClient.guilds.cache.keys())
    .catch((error) => console.error("Guild settings warm-up failed:", error));
  serverEmojiRefresh = refreshAveroServerEmojis(readyClient);
  if (process.env.CREATOR_INVITE_ATTRIBUTION_ENABLED === "true") await warmCreatorInviteCache(readyClient, log);
  // Recover persisted voice sessions before attaching live listeners. This
  // prevents startup cleanup from racing a just-joined member's voice event.
  stopLiveLeaderboards = await startLiveLeaderboards(readyClient, getPrismaClient(), log);
  stopCommandReminders = startCommandReminders(readyClient, getPrismaClient(), log);
  stopCreatorUploadMonitoring = startCreatorUploadMonitoring(readyClient, getPrismaClient(), log);
  registerLiveLeaderboardEvents(readyClient, getPrismaClient(), log);
  await Promise.all([serverEmojiRefresh, guildSettingsWarmup]);
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || message.webhookId) return;
  if (!message.guildId) {
    try {
      await handleCreatorApplicantDM(message, getPrismaClient());
    } catch (error) {
      console.error("Creator Boost applicant DM failed:", error);
    }
    return;
  }

  if (message.channel.isThread?.()) {
    try {
      if (await handleCreatorStaffThreadMessage(message, getPrismaClient())) return;
    } catch (error) {
      console.error("Creator Boost staff DM relay failed:", error);
      return;
    }
  }

  try {
    await handleAutoReactionMessage(message, getPrismaClient());
  } catch (error) {
    console.error("Auto-reaction message handler failed:", error);
  }

  try {
    await handleAutoResponseMessage(message, getPrismaClient());
  } catch (error) {
    console.error("Autoresponder message handler failed:", error);
  }

  try {
    await handleMemberMessageMilestone(message, getPrismaClient());
  } catch (error) {
    console.error("Message milestone handler failed:", error);
  }

  // Open the intro only for an explicit @Avero mention.
  if (client.user && hasExplicitAveroMention(message, client.user.id)) {
    const guildSettings = await getGuildSettings(getPrismaClient(), message.guildId);
    const introSettings = guildSettings.introSettings ?? {};
    const intro = new ContainerBuilder().setAccentColor(0x3A3D45);
    intro.addTextDisplayComponents(new TextDisplayBuilder().setContent(
      "-# AVERO • SERVER ASSISTANT\n## " + getFlaticonEmoji("handshake", "👋") + " " + (introSettings.title || "Hey, I'm Avero.") + "\n" +
      (introSettings.description || "Games, coins, collectibles. The good stuff.") + "\n-# Start with **/games**, **/daily** or **/shop**."
    ));
    const introButtons = Array.isArray(introSettings.buttons) && introSettings.buttons.length
      ? introSettings.buttons.slice(0, 2)
      : [{ label: "Support", url: AVERO_SUPPORT_URL }];
    intro.addActionRowComponents(new ActionRowBuilder().addComponents(
      introButtons.map((button) => new ButtonBuilder().setLabel(button.label).setStyle(ButtonStyle.Link).setURL(button.url))
    ));
    await message.channel.send({
      flags: MessageFlags.IsComponentsV2,
      components: [intro],
      allowedMentions: { parse: [] }
    }).catch((error) => console.error("Mention intro panel failed:", error));
  }

});

client.on(Events.MessageCreate, async (message) => {
  if (!message.guildId || message.author.bot || message.webhookId) return;
  await serverEmojiRefresh.catch(() => {});
  try {
    if (await handleReputationPrefix(message, getPrismaClient())) return;
    await handleAveroPrefixMessage(message, commands);
  } catch (error) {
    console.error("Avero prefix router failed:", error);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
    if (interaction.customId?.startsWith("avero-help|")) {
      const topic = interaction.customId.split("|")[1];
      const help = {
        profile: "**Profile help**\nUse /profile to view your card. Use /profile-edit to update your bio or upload a banner. The profile controls let you change your accent, background, frames, titles and badge showcase.",
        pet: "**Pet Club help**\nUse /pet to adopt a companion, then use Feed, Play and Rest to care for it. Wardrobe and Style shop let you equip and collect cosmetic accessories.",
        admin: "**Server setup help**\nUse /setup to check the server, then /config to manage Avero settings. Server configuration requires Administrator permission or a staff role explicitly granted /config access in Roles & Permissions."
      };
      await interaction.reply({ content: help[topic] ?? "Run /help to browse Avero's command guide.", flags: MessageFlags.Ephemeral });
      return;
    }
  if (isButtonLikeInteraction(interaction) && interaction.customId.startsWith("avero-rep|")) {
    try {
      const action = interaction.customId.split("|")[1];
      // The negative-vote action opens a modal and must remain the initial response.
      // Other reputation buttons can be acknowledged before any member/SQLite lookups.
      const componentInteraction = action === "negative"
        ? interaction
        : await acknowledgeComponentUpdate(interaction);
      await handleReputationComponent(componentInteraction, getPrismaClient());
    } catch (error) {
      console.error("Reputation component failed:", error);
      const payload = { content: "Avero couldn't process that reputation action. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (isButtonLikeInteraction(interaction) && interaction.customId.startsWith("avero-creator|")) {
    try {
      await handleCreatorReviewButton(interaction, getPrismaClient());
    } catch (error) {
      console.error("Creator Boost review failed:", error);
      const payload = { content: "Avero couldn't process that creator review. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (isButtonLikeInteraction(interaction) && interaction.customId.startsWith("avero-creator-dm|reply|")) {
    try {
      await showCreatorConversationReplyModal(interaction);
    } catch (error) {
      console.error("Creator Boost DM reply modal failed:", error);
      const payload = { content: "Avero couldn't open the reply form. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (isButtonLikeInteraction(interaction) || interaction.isStringSelectMenu() || interaction.isRoleSelectMenu() || interaction.isUserSelectMenu() || interaction.isChannelSelectMenu()) {
    if (isButtonLikeInteraction(interaction) && interaction.customId.startsWith("avero-ask|")) {
      try {
        const acknowledgedInteraction = await acknowledgeComponentUpdate(interaction);
        const prisma = getPrismaClient();
        const settings = await getGuildSettings(prisma, interaction.guildId);
        await handleMoneyRequestButton(acknowledgedInteraction, prisma, settings);
      } catch (error) {
        console.error("Money request response failed:", error);
        const payload = { content: "Avero could not process that request. Please try again.", flags: MessageFlags.Ephemeral };
        if (interaction.deferred) await interaction.followUp(payload).catch(() => {});
        else if (interaction.replied) await interaction.followUp(payload).catch(() => {});
        else await interaction.reply(payload).catch(() => {});
      }
      return;
    }
    if ((isButtonLikeInteraction(interaction) || interaction.isStringSelectMenu() || interaction.isRoleSelectMenu() || interaction.isUserSelectMenu() || interaction.isChannelSelectMenu()) &&
        interaction.customId.startsWith("avero-config-select|")) {
      try {
        const [, action, extra] = interaction.customId.split("|");
        const opensModal = ((action === "bonus-role" || action === "bonus-user") && extra === "edit") ||
          action === "reaction-user-paste" || action === "reaction-paste";
        const componentInteraction = opensModal
          ? interaction
          : await acknowledgeComponentUpdate(interaction);
        await handleConfigSelect(componentInteraction, getPrismaClient());
      } catch (error) {
        const [, action] = interaction.customId.split("|");
        console.error("Config selection failed (action: " + action + ", guild: " + interaction.guildId + "):", error);
        const isComponentsV2 = Boolean(interaction.message?.flags?.has?.(MessageFlags.IsComponentsV2));
        const isExpectedError = error instanceof TypeError || error instanceof RangeError || error?.name === "Error";
        const message = isExpectedError && error.message
          ? error.message
          : "Avero couldn't process that config selection. Please try again.";
        if (interaction.deferred && !isComponentsV2) {
          await interaction.editReply({ content: message, components: [] }).catch(() => {});
        } else {
          const payload = { content: message, flags: MessageFlags.Ephemeral };
          if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
          else await interaction.reply(payload).catch(() => {});
        }
      }
      return;
    }
    if (isButtonLikeInteraction(interaction) && interaction.customId.startsWith("avero-autoresponder|")) {
      try {
        const [, action, , field] = interaction.customId.split("|");
        const opensModal = isAutoresponderPanelModalAction(action, field);
        const componentInteraction = opensModal || action === "refresh"
          ? interaction
          : await acknowledgeComponentUpdate(interaction);
        await handleAutoresponderPanelButton(componentInteraction, getPrismaClient());
      }
      catch (error) {
        console.error("Autoresponder panel button failed:", error);
        const payload = { content: error instanceof TypeError || error instanceof RangeError ? error.message : "Avero couldn't process that autoresponder action.", flags: MessageFlags.Ephemeral };
        if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
        else await interaction.reply(payload).catch(() => {});
      }
      return;
    }
    if ((interaction.isStringSelectMenu() || interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu() || interaction.isUserSelectMenu()) && interaction.customId.startsWith("avero-autoresponder|")) {
      try {
        const [kind] = interaction.customId.slice("avero-autoresponder|".length).split("|");
        const selected = interaction.values?.[0];
        const opensModal = kind === "rule-response" ||
          (kind === "rule-member-mode" && (selected === "id" || selected === "mention")) ||
          (kind === "milestone-do" && selected === "edit");
        const componentInteraction = opensModal
          ? interaction
          : await acknowledgeComponentUpdate(interaction);
        await handleAutoresponderPanelSelect(componentInteraction, getPrismaClient());
      }
      catch (error) {
        console.error("Autoresponder panel selection failed:", error);
        const payload = { content: error instanceof TypeError || error instanceof RangeError ? error.message : "Avero couldn't process that autoresponder selection.", flags: MessageFlags.Ephemeral };
        if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
        else await interaction.reply(payload).catch(() => {});
      }
      return;
    }
    if (isButtonLikeInteraction(interaction) && interaction.customId.startsWith("avero-config|")) {
      try {
        await handleConfigButton(interaction, getPrismaClient());
      } catch (error) {
        console.error("Config button failed (action: " + interaction.customId.split("|")[1] + ", guild: " + interaction.guildId + "):", error);
        const payload = {
          content: "Avero couldn't open that settings page. Please try again. If it keeps happening, ask an admin to check the bot logs.",
          flags: MessageFlags.Ephemeral
        };
        if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
        else await interaction.reply(payload).catch(() => {});
      }
      return;
    }
    if (!interaction.customId.startsWith("avero|")) return;
    try {
      if (!interaction.guildId) {
        await interaction.reply({ content: "Avero games and currency are available inside a server.", flags: MessageFlags.Ephemeral });
        return;
      }
      const action = interaction.customId.split("|")[2];
      if (action?.startsWith("bj_")) {
        const settings = await getGuildSettings(getPrismaClient(), interaction.guildId);
        if (!settings.gamesEnabled) {
          await interaction.reply({ content: "Games are paused by this server's admins.", flags: MessageFlags.Ephemeral });
          return;
        }
        await handleBlackjackComponent(interaction, getPrismaClient());
        return;
      }
      if (action?.startsWith("pet_")) {
        await handlePetComponent(interaction, getPrismaClient());
        return;
      }
      if (action.startsWith("leaderboard_")) {
        const ownerId = interaction.customId.split("|")[1];
        if (ownerId !== interaction.user.id) {
          await interaction.reply({ content: "This leaderboard belongs to another member. Run /leaderboard to open your own.", flags: MessageFlags.Ephemeral });
          return;
        }
        if (action === "leaderboard_info") {
          await interaction.reply({
            content: "These are Avero-wide rankings. Use the previous and next controls to browse pages, and the category control to switch rankings.",
            flags: MessageFlags.Ephemeral
          });
          return;
        }
        await interaction.deferUpdate();
        const prisma = getPrismaClient();
        if (action === "leaderboard_category") {
          const currentCategory = interaction.customId.split("|")[3] ?? "money";
          const category = nextLeaderboardCategory(currentCategory);
          await interaction.editReply(await renderLeaderboardPage(
            prisma, category, ownerId, 0, interaction.client.user.displayAvatarURL({ size: 128 })
          ));
          return;
        }
        const payload = interaction.customId.split("|")[3] ?? "";
        const [category, pageValue] = payload.split(":");
        if (!Object.hasOwn(LEADERBOARD_CATEGORIES, category)) return;
        const page = Number.parseInt(pageValue, 10);
        await interaction.editReply(await renderLeaderboardPage(
          prisma, category, ownerId, Number.isInteger(page) ? page : 0,
          interaction.client.user.displayAvatarURL({ size: 128 })
        ));
        return;
      }
      // Opening a modal must be the initial acknowledgement; deferUpdate would make
      // Discord reject showModal. The modal submit performs the current feature check.
      if (action === "profile_bio") {
        await showProfileBioModal(interaction);
        return;
      }
      if (action === "profile_accent_custom") {
        await showProfileAccentModal(interaction);
        return;
      }
      const acknowledgedInteraction = await acknowledgeComponentUpdate(interaction);
      const prisma = getPrismaClient();
      await guildSettingsWarmup;
      const settings = await getGuildSettings(prisma, interaction.guildId);
      const gameActions = new Set(["games", "guess", "coinflip", "rps", "vault", "pick3_start", "pick3", "mine_start", "mine_pick"]);
      const currencyActions = new Set(["balance", "daily", "work", "scavenge", "shop", "shop_page", "shop_category", "buy", "inventory", "collections", "collections_page", "work_page", "collection_page", "collection_first", "collection_prev", "collection_next", "collection_last", "item", "equip_badge", "unequip_badge", "equip_frame", "unequip_frame", "equip_avatar_decoration", "unequip_avatar_decoration", "profile_accent", "profile_banner", "profile_avatar", "profile_frame", "profile_badges", "profile_accent_select", "profile_banner_select", "profile_style_select", "profile_badges_select", "cosmetic_accent_select"]);
      if (gameActions.has(action) && !settings.gamesEnabled) {
        await acknowledgedInteraction.followUp({ content: "Games are paused by this server's admins.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (currencyActions.has(action) && !settings.currencyEnabled) {
        await acknowledgedInteraction.followUp({ content: "Currency is paused by this server's admins.", flags: MessageFlags.Ephemeral });
        return;
      }
      await handleGameComponent(acknowledgedInteraction, { prisma, settings });
    } catch (error) {
      console.error("Game component failed:", error);
      const payload = { content: "Avero could not complete that action. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("avero-creator-dm-reply|")) {
    try {
      await handleCreatorConversationReplyModal(interaction, getPrismaClient());
    } catch (error) {
      console.error("Creator Boost DM reply failed:", error);
      const payload = { content: "Avero couldn't deliver your reply. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.deferred) await interaction.editReply(payload).catch(() => {});
      else if (interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("avero-creator-reject|")) {
    try {
      await handleCreatorRejectionModal(interaction, getPrismaClient());
    } catch (error) {
      console.error("Creator rejection form failed:", error);
      const payload = { content: "Avero couldn't reject that Creator Boost application. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.deferred) await interaction.editReply(payload).catch(() => {});
      else if (interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("avero-creator-apply|")) {
    try {
      await handleCreatorApplicationModal(interaction, getPrismaClient());
    } catch (error) {
      console.error("Creator application form failed:", error);
      const payload = { content: "Avero couldn't submit your Creator Boost application. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.deferred) await interaction.editReply(payload).catch(() => {});
      else if (interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("avero-rep|")) {
    try {
      await handleReputationModal(interaction, getPrismaClient());
    } catch (error) {
      console.error("Reputation modal failed:", error);
      const payload = {
        ...gamePayload(createGamePanel({
          title: "Reputation unavailable",
          eyebrow: "AVERO / REPUTATION",
          description: error instanceof RangeError || error instanceof TypeError ? error.message : "Avero couldn't save that reputation vote.",
          footer: "SERVER-SCOPED"
        })),
        allowedMentions: { parse: [] }
      };
      if (interaction.deferred) await interaction.editReply(payload).catch(() => {});
      else if (interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("avero-profile-accent|")) {
    try {
      if (!interaction.guildId) {
        await interaction.reply({ content: "Profile customization is available inside a server.", flags: MessageFlags.Ephemeral });
        return;
      }
      const acknowledgedInteraction = await acknowledgeProfileCommand(interaction, MessageFlags.Ephemeral);
      const prisma = getPrismaClient();
      const settings = await getGuildSettings(prisma, interaction.guildId);
      await handleProfileAccentModal(acknowledgedInteraction, prisma, settings);
    } catch (error) {
      console.error("Profile accent update failed:", error);
      const payload = { content: "Avero couldn't save your profile accent. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.deferred) await interaction.editReply(payload).catch(() => {});
      else if (interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("avero-profile-bio|")) {
    try {
      if (!interaction.guildId) {
        await interaction.reply({ content: "Profile customization is available inside a server.", flags: MessageFlags.Ephemeral });
        return;
      }
      const acknowledgedInteraction = await acknowledgeComponentUpdate(interaction);
      const prisma = getPrismaClient();
      const settings = await getGuildSettings(prisma, interaction.guildId);
      await handleProfileBioModal(acknowledgedInteraction, prisma, settings);
    } catch (error) {
      console.error("Profile bio update failed:", error);
      const payload = { content: "Avero couldn't save your profile bio. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("avero-autoresponder|")) {
    try {
      const acknowledgedInteraction = await acknowledgeProfileCommand(interaction, MessageFlags.Ephemeral);
      await handleAutoresponderPanelModal(acknowledgedInteraction, getPrismaClient());
    } catch (error) {
      console.error("Autoresponder panel modal failed:", error);
      const payload = { content: error instanceof TypeError || error instanceof RangeError ? error.message : "Avero couldn't save that autoresponder setting.", flags: MessageFlags.Ephemeral };
      if (interaction.deferred) await interaction.editReply(payload).catch(() => {});
      else if (interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("avero-config-modal|")) {
    try {
      const acknowledgedInteraction = await acknowledgeProfileCommand(interaction, MessageFlags.Ephemeral);
      await handleConfigModal(acknowledgedInteraction, getPrismaClient());
    } catch (error) {
      const message = error instanceof TypeError || error instanceof RangeError ? error.message : "Settings could not be saved. Check the values and try again.";
      const payload = { content: message, flags: MessageFlags.Ephemeral };
      if (interaction.deferred) await interaction.editReply(payload).catch(() => {});
      else if (interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }
  if (interaction.isAutocomplete()) {
    const command = commandMap.get(interaction.commandName);
    if (typeof command?.autocomplete !== "function") return;
    try {
      await command.autocomplete(interaction);
    } catch (error) {
      console.error("Command autocomplete failed (" + interaction.commandName + "):", error);
      await interaction.respond([]).catch(() => {});
    }
    return;
  }
  if (!interaction.isChatInputCommand()) return;

  const command = commandMap.get(interaction.commandName);
  if (!command) return;

  if (!interaction.guildId) {
    await interaction.reply({ content: "Avero commands can only be used inside a server.", flags: MessageFlags.Ephemeral });
    return;
  }

  try {
    // Profile rendering and editing both touch SQLite before their command
    // handlers can otherwise acknowledge. Defer first, preserving each
    // command's response format and visibility.
    const commandInteraction = interaction.commandName === "pet"
      ? await acknowledgeProfileCommand(interaction, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2)
      : interaction.commandName === "reminders"
        ? await acknowledgeProfileCommand(interaction, MessageFlags.Ephemeral)
        : interaction.commandName === "profile"
      ? await acknowledgeProfileCommand(interaction, MessageFlags.IsComponentsV2)
      : interaction.commandName === "profile-edit"
        ? await acknowledgeProfileCommand(interaction, MessageFlags.Ephemeral)
        : interaction.commandName === "rep"
          ? await acknowledgeProfileCommand(interaction, interaction.options.getSubcommand() === "give" ? MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 : MessageFlags.IsComponentsV2)
          : interaction.commandName === "work"
            ? await acknowledgeProfileCommand(interaction)
            : interaction;

    // Database-backed commands receive a shared Prisma client. Keep this explicit so newly added economy/profile commands cannot silently miss injection.
    const prisma = getPrismaClient();
    await guildSettingsWarmup;
    const settings = await getGuildSettings(prisma, interaction.guildId);
    if (!isAveroCommandAllowed(settings, interaction.member, interaction.commandName, interaction.guild?.ownerId, interaction.memberPermissions)) {
      const denied = { content: "You do not have permission to use this Avero command. Ask a server administrator to review Roles & Permissions in /config.", flags: MessageFlags.Ephemeral };
      if (["pet", "profile", "rep"].includes(interaction.commandName)) {
        const screen = interaction.commandName === "pet" ? "PET CLUB" : interaction.commandName === "rep" ? "REPUTATION" : "PROFILE";
        await commandInteraction.editReply(gamePayload(createGamePanel({
          title: "Command unavailable",
          eyebrow: "AVERO / " + screen,
          description: "You do not have permission to use this Avero command. Ask a server administrator to review Roles & Permissions in /config.",
          footer: "SERVER-SCOPED"
        })));
      } else if (commandInteraction.deferred || commandInteraction.replied) await commandInteraction.editReply(denied);
      else await commandInteraction.reply(denied);
      return;
    }
    if (gameCommandNames.has(interaction.commandName) && !settings.gamesEnabled) {
      await commandInteraction.reply({ content: "Games are paused by this server's admins.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (currencyCommandNames.has(interaction.commandName) && !settings.currencyEnabled) {
      if (interaction.commandName === "pet") {
        await commandInteraction.editReply(gamePayload(createGamePanel({
          title: "Pet economy paused",
          eyebrow: "AVERO / PET CLUB",
          description: "Currency features are paused by this server's admins, so pet purchases and rewards are unavailable right now."
        })));
      } else {
        await commandInteraction.reply({ content: "Currency is paused by this server's admins.", flags: MessageFlags.Ephemeral });
      }
      return;
    }
    const commandStartedAt = Date.now();
    await command.execute(commandInteraction, { prisma, settings, commands, now: new Date(interaction.createdTimestamp ?? Date.now()) });
    log.info("/" + interaction.commandName, ((Date.now() - commandStartedAt) + "ms"), "guild:" + interaction.guildId);
  } catch (error) {
    if (error?.code === 10062) {
      log.warn("Discord interaction expired before acknowledgement (" + interaction.commandName + "); user must retry.");
      return;
    }
    console.error("Command execution failed (" + interaction.commandName + "):", error);
    const payload = {
      embeds: [
        createEmbed({
          title: getFlaticonEmoji("warning", ICONS.error) + " Command failed",
          description: "Avero could not complete that command. Please try again later.",
          color: THEME.colors.danger,
          footer: "AveroUI • Shared response style"
        })
      ]
    };

    // Replace a deferred placeholder instead of leaving "thinking..." visible
    // and sending a second message. Only new replies/follow-ups need Ephemeral.
    const v2DeferredCommand = new Map([
      ["pet", ["Pet feature unavailable", "AVERO / PET CLUB"]],
      ["profile", ["Profile unavailable", "AVERO / PROFILE"]],
      ["rep", ["Reputation unavailable", "AVERO / REPUTATION"]],
      ["config", ["Settings unavailable", "AVERO / CONFIG"]],
      ["setup", ["Setup check unavailable", "AVERO / SETUP"]],
      ["perks", ["Role perks unavailable", "AVERO / PERKS"]],
      ["autoresponder", ["Autoresponder unavailable", "AVERO / AUTORESPONDER"]]
    ]).get(interaction.commandName) ??
      (interaction.commandName === "titles" && interaction.options.getString("action") === "buy"
        ? ["Title shop unavailable", "AVERO / TITLES"]
        : null);
    if (v2DeferredCommand && interaction.deferred) {
      const description = interaction.commandName === "pet"
        ? "Avero couldn't complete that pet action. Please open /pet view and try again."
        : interaction.commandName === "profile"
          ? "Avero couldn't load that profile. Please try again in a moment."
          : interaction.commandName === "rep"
            ? "Avero couldn't complete that reputation action. Please try again in a moment."
            : "Avero couldn't complete that screen. Please try again in a moment.";
      await interaction.editReply(gamePayload(createGamePanel({
        title: v2DeferredCommand[0],
        eyebrow: v2DeferredCommand[1],
        description
      }))).catch(() => {});
    } else if (interaction.deferred) {
      await interaction.editReply(payload).catch(() => {});
    } else if (interaction.replied) {
      await interaction.followUp({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
    } else {
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

client.on(Events.GuildMemberAdd, async (member) => {
  try {
    const attribution = await handleCreatorMemberJoin(member, getPrismaClient(), log);
    if (attribution.attributed) await processCreatorMilestoneRewards(member.guild, getPrismaClient(), attribution.inviterId);
  } catch (error) {
    console.error("Creator invite attribution failed:", error);
  }
});
client.on(Events.GuildCreate, () => {
  serverEmojiRefresh = refreshAveroServerEmojis(client);
  if (process.env.CREATOR_INVITE_ATTRIBUTION_ENABLED === "true") void warmCreatorInviteCache(client, log);
});
client.on(Events.GuildDelete, () => { serverEmojiRefresh = refreshAveroServerEmojis(client); });
client.on(Events.GuildEmojisUpdate, () => { serverEmojiRefresh = refreshAveroServerEmojis(client); });

client.on(Events.Error, (error) => {
  console.error("Discord client error:", error);
});

const shutdown = async (signal) => {
  log.system("Shutdown signal", signal);
  if (stopCommandReminders) {
    stopCommandReminders();
    stopCommandReminders = null;
  }
  if (stopCreatorUploadMonitoring) {
    stopCreatorUploadMonitoring();
    stopCreatorUploadMonitoring = null;
  }
  if (stopLiveLeaderboards) {
    await stopLiveLeaderboards().catch((error) => console.error("Live leaderboard shutdown flush failed:", error));
    stopLiveLeaderboards = null;
  }
  client.destroy();
  await disconnectPrismaClient().catch((error) => console.error("Database disconnect failed:", error));
  process.exit(0);
};
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

// Open the database connection before Discord begins delivering interactions.
try {
  await getPrismaClient().$connect();
  log.ok("Database connection ready");
} catch (error) {
  console.error("Database pre-connect failed; database-backed commands may fail until the connection is restored:", error?.message ?? error);
}

try {
  await client.login(config.token);
} catch (error) {
  console.error("Discord login failed. Check DISCORD_TOKEN and bot access.");
  process.exitCode = 1;
  await client.destroy();
  await disconnectPrismaClient().catch(() => {});
}

}
