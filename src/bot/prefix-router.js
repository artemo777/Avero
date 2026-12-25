import { MessageFlags } from "discord.js";
import { getPrismaClient } from "../db/client.js";
import { getGuildSettings } from "../db/guild-settings-repository.js";
import { answerAveroQuestion, generateAveroImage } from "./ai.js";
import { isAveroCommandAllowed } from "./command-permissions.js";

export const PREFIX_COMMAND_ALIASES = Object.freeze({
  wallet: "balance", bal: "balance", coins: "balance",
  claim: "daily", payday: "daily",
  expedition: "scavenge", explore: "scavenge",
  bag: "inventory", items: "inventory",
  collectibles: "collections", collection: "collections",
  careers: "work", job: "work",
  mini: "games", play: "games",
  store: "shop", market: "shop",
  rep: "rep", reputation: "rep",
  helpme: "help", commands: "help",
  flip: "coinflip", cf: "coinflip",
  rockpaper: "rps", rockpaperscissors: "rps"
});

const GAME_COMMANDS = new Set(["games", "coinflip", "guess", "rps", "vault"]);
const CURRENCY_COMMANDS = new Set(["ask", "balance", "daily", "work", "scavenge", "shop", "buy", "inventory", "contracts", "perks"]);

export function resolvePrefixCommandName(name) {
  const normalized = String(name ?? "").toLowerCase();
  return PREFIX_COMMAND_ALIASES[normalized] ?? normalized;
}

export function tokenizePrefixArguments(input) {
  const tokens = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = pattern.exec(String(input ?? ""))) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

function optionValue(option, raw, message) {
  if (raw === undefined) return null;
  switch (option.type) {
    case 4: {
      if (!/^-?\d+$/.test(String(raw).trim())) return null;
      const value = Number(raw);
      return Number.isSafeInteger(value) ? value : null;
    }
    case 10: {
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    }
    case 5:
      if (/^(true|yes|on)$/i.test(raw)) return true;
      if (/^(false|no|off)$/i.test(raw)) return false;
      return null;
    case 6:
    case 7:
    case 8:
    case 9: {
      const mention = raw.match(/^<@!?([0-9]{15,22})>$|^<@&([0-9]{15,22})>$|^<#([0-9]{15,22})>$/);
      const id = mention?.[1] ?? mention?.[2] ?? mention?.[3] ?? raw;
      if (!/^[0-9]{15,22}$/.test(id)) return null;
      if (option.type === 6) return message.guild.members.cache.get(id)?.user ?? null;
      if (option.type === 7) return message.guild.channels.cache.get(id) ?? null;
      if (option.type === 8) return message.guild.roles.cache.get(id) ?? null;
      return message.guild.members.cache.get(id)?.user ?? message.guild.roles.cache.get(id) ?? null;
    }
    default:
      return raw;
  }
}

function buildOptions(definitions, tokens, message, subcommand, group) {
  const values = new Map();
  let tokenIndex = 0;
  definitions.forEach((definition) => {
    const raw = definition.type === 11 ? undefined : tokens[tokenIndex++];
    const value = definition.type === 11 ? null : optionValue(definition, raw, message);
    if (definition.required && definition.type !== 11 && (value === null || value === undefined || value === "")) {
      throw new Error("Invalid value for " + definition.name + ".");
    }
    if (raw !== undefined && definition.choices?.length &&
        !definition.choices.some((choice) => choice.value === value)) {
      throw new Error("Choose a valid option for " + definition.name + ".");
    }
    values.set(definition.name, value);
  });
  const get = (name) => values.get(name) ?? null;
  return {
    getString: (name) => get(name),
    getInteger: (name) => get(name),
    getNumber: (name) => get(name),
    getBoolean: (name) => get(name),
    getUser: (name) => get(name),
    getMember: (name) => {
      const user = get(name);
      return user ? message.guild.members.cache.get(user.id) ?? null : null;
    },
    getRole: (name) => get(name),
    getChannel: (name) => get(name),
    getMentionable: (name) => get(name),
    getAttachment: (name) => name === definitions.find((item) => item.name === name)?.name ? message.attachments.first() ?? null : null,
    getSubcommand: (required = true) => {
      if (!subcommand && required) throw new Error("A subcommand is required.");
      return subcommand ?? null;
    },
    getSubcommandGroup: (required = true) => {
      if (!group && required) throw new Error("A subcommand group is required.");
      return group ?? null;
    },
    getFocused: () => null,
    data: [...values].map(([name, value]) => ({ name, value }))
  };
}

export function parseCommandArguments(command, input, message) {
  const tokens = [...input];
  const definitions = command.data.options ?? [];
  let subcommand = null;
  let group = null;
  let activeDefinitions = definitions;

  const first = definitions[0];
  if (first && (first.type === 1 || first.type === 2)) {
    const selected = definitions.find((entry) => entry.name === tokens[0]);
    if (!selected) throw new Error("Choose a valid subcommand: " + definitions.map((entry) => entry.name).join(", ") + ".");
    tokens.shift();
    if (selected.type === 2) {
      group = selected.name;
      const nestedName = tokens.shift();
      const nested = (selected.options ?? []).find((entry) => entry.name === nestedName && entry.type === 1);
      if (!nested) throw new Error("Choose a subcommand in " + group + ": " + (selected.options ?? []).map((entry) => entry.name).join(", ") + ".");
      subcommand = nested.name;
      activeDefinitions = nested.options ?? [];
    } else {
      subcommand = selected.name;
      activeDefinitions = selected.options ?? [];
    }
  }

  let requiredTokenIndex = 0;
  const missing = activeDefinitions.find((option) => {
    if (option.type === 11) return option.required && !message.attachments?.size;
    const raw = tokens[requiredTokenIndex++];
    return option.required && raw === undefined;
  });
  if (missing) throw new Error("Missing required argument: " + missing.name + ". Use `/" + command.data.name + "` in Discord to see its options.");
  const options = buildOptions(activeDefinitions, tokens, message, subcommand, group);
  return { options, subcommand, group };
}

function prefixInteraction(message, options) {
  let responseMessage = null;
  const interaction = {
    id: message.id,
    token: "",
    applicationId: message.client.user.id,
    guildId: message.guildId,
    channelId: message.channelId,
    guild: message.guild,
    channel: message.channel,
    client: message.client,
    user: message.author,
    member: message.member,
    memberPermissions: message.member?.permissions ?? null,
    appPermissions: message.guild.members.me?.permissionsIn(message.channel) ?? null,
    createdTimestamp: message.createdTimestamp,
    options,
    replied: false,
    deferred: false,
    async reply(payload) {
      const normalized = typeof payload === "string" ? { content: payload } : { ...payload };
      if (typeof normalized.flags === "number") {
        normalized.flags &= ~MessageFlags.Ephemeral;
        if (normalized.flags === 0) delete normalized.flags;
      }
      normalized.allowedMentions ??= { parse: [], repliedUser: false };
      responseMessage = await message.reply(normalized);
      this.replied = true;
      return responseMessage;
    },
    async deferReply() {
      this.deferred = true;
      await message.channel.sendTyping().catch(() => {});
    },
    async showModal() {
      return this.reply({
        content: "This action needs a Discord form. Open the matching slash command from Discord's command menu to continue."
      });
    },
    async editReply(payload) {
      if (responseMessage) return responseMessage.edit(payload);
      responseMessage = await message.reply(payload);
      this.replied = true;
      return responseMessage;
    },
    async followUp(payload) {
      const normalized = typeof payload === "string" ? { content: payload } : { ...payload };
      if (typeof normalized.flags === "number") {
        normalized.flags &= ~MessageFlags.Ephemeral;
        if (normalized.flags === 0) delete normalized.flags;
      }
      normalized.allowedMentions ??= { parse: [], repliedUser: false };
      return message.reply(normalized);
    },
    async fetchReply() {
      return responseMessage;
    },
    async deleteReply() {
      if (responseMessage) await responseMessage.delete();
    }
  };
  return interaction;
}

export function parseAveroImageRequest(input) {
  const match = String(input ?? "").trim().match(/^(?:generate|create|make)\s+(?:me\s+)?(?:an?\s+)?(?:picture|image|photo|illustration|drawing)\s+(?:of\s+)?([\s\S]+)$/i);
  return match?.[1]?.trim().slice(0, 800) || null;
}

export async function handleAveroPrefixMessage(message, commands) {
  if (!message.guildId || message.author.bot || message.webhookId) return false;
  const content = String(message.content ?? "").trim();
  const match = content.match(/^avero(?:\s+([\s\S]*))?$/i);
  if (!match) return false;

  const imagePrompt = parseAveroImageRequest(match[1] ?? "");
  if (imagePrompt) {
    let typingTimer;
    try {
      await message.channel.sendTyping().catch(() => {});
      typingTimer = setInterval(() => { message.channel.sendTyping().catch(() => {}); }, 8000);
      typingTimer.unref?.();
      const generated = await generateAveroImage({ prompt: imagePrompt, userId: message.author.id });
      if (!generated.ok) {
        await message.reply({ content: generated.message, allowedMentions: { parse: [], repliedUser: false } });
      } else {
        await message.reply({
          content: "🎨 Here is the picture you asked for.",
          files: [{ attachment: generated.buffer, name: generated.filename }],
          allowedMentions: { parse: [], repliedUser: false }
        });
      }
    } catch (error) {
      console.error("Avero image generation handler failed:", error?.message ?? error);
      await message.reply({ content: "I could not generate that image right now. Please try again shortly.", allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
    } finally {
      if (typingTimer) clearInterval(typingTimer);
    }
    return true;
  }

  const input = tokenizePrefixArguments(match[1] ?? "");
  const commandName = input.shift()?.toLowerCase();
  const command = commandName ? commands.find((entry) => entry.data.name === commandName) : null;

  if (command) {
    try {
      const parsed = parseCommandArguments(command, input, message);
      const interaction = prefixInteraction(message, parsed.options);
      const prisma = getPrismaClient();
      const settings = await getGuildSettings(prisma, message.guildId);
      if (!isAveroCommandAllowed(settings, message.member, command.data.name, message.guild?.ownerId)) {
        await interaction.reply({ content: "You do not have permission to use this Avero command. Ask a server administrator to review Roles & Permissions in /config." });
        return true;
      }
      if (GAME_COMMANDS.has(command.data.name) && !settings.gamesEnabled) {
        await interaction.reply({ content: "Games are paused by this server's admins." });
        return true;
      }
      if (CURRENCY_COMMANDS.has(command.data.name) && !settings.currencyEnabled) {
        await interaction.reply({ content: "Currency is paused by this server's admins." });
        return true;
      }
      await command.execute(interaction, { prisma, settings, commands });
      return true;
    } catch (error) {
      const text = error instanceof TypeError || error instanceof RangeError
        ? error.message
        : (error?.message?.includes("required argument") || error?.message?.startsWith("Choose a valid"))
          ? error.message
          : "I couldn't run that command. Try `avero help` or use its slash-command version for interactive options.";
      await message.reply({ content: text, allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
      return true;
    }
  }

  let typingTimer;
  try {
    await message.channel.sendTyping().catch(() => {});
    typingTimer = setInterval(() => { message.channel.sendTyping().catch(() => {}); }, 8000);
    typingTimer.unref?.();
    const answer = await answerAveroQuestion({ message, commands });
    await message.reply({ content: answer.slice(0, 1900), allowedMentions: { parse: [], repliedUser: false } });
  } catch (error) {
    console.error("Avero AI assistant failed:", error);
    await message.reply({
      content: "I couldn't answer that right now. Try `avero help` to see available commands.",
      allowedMentions: { parse: [], repliedUser: false }
    }).catch(() => {});
  } finally {
    if (typingTimer) clearInterval(typingTimer);
  }
  return true;
}
