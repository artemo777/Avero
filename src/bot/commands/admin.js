import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { loadFlaticonIconBuffer } from "../../../averoui/asset-loader.js";
import { PROFILE_ACCENT_PRESETS, renderProfileAccentEmoji } from "../../../averoui/profile-accent-emojis.js";
import { FLATICON_ICONS } from "../../../averoui/flaticon-icons.js";
import { SHOP_ITEMS } from "../shop-catalog.js";
import { adjustAdminInventory } from "../../db/admin-economy-repository.js";
import { getServerEmoji, getFlaticonEmoji, setServerEmojis } from "../../../averoui/server-emojis.js";

const ITEM_ACTION_CHOICES = [
  { name: "Grant", value: "grant" },
  { name: "Remove", value: "remove" }
];
function canManageEconomy(interaction) {
  const permissions = interaction.memberPermissions ?? interaction.member?.permissions;
  return Boolean(
    permissions?.has(PermissionFlagsBits.Administrator) ||
    permissions?.has(PermissionFlagsBits.ManageGuild)
  );
}

export async function isApplicationOwner(interaction) {
  let application = interaction.client?.application;
  if (!application?.owner && typeof application?.fetch === "function") {
    application = await application.fetch().catch(() => null);
  }
  const owner = application?.owner;
  const ownerId = owner?.id ?? owner?.ownerId;
  return Boolean(ownerId && interaction.user?.id === ownerId);
}

export async function syncFlaticonEmojis(guild, loadIcon = loadFlaticonIconBuffer, loadAccentIcon = renderProfileAccentEmoji) {
  if (!guild?.emojis?.fetch || !guild?.emojis?.create) throw new TypeError("A server emoji manager is required.");
  const existing = await guild.emojis.fetch();
  const byName = new Map([...existing.values()].map((emoji) => [emoji.name, emoji]));
  const flaticonUploadEnabled = process.env.AVERO_FLATICON_EMOJI_UPLOAD_ENABLED === "true";
  const flaticonNames = flaticonUploadEnabled ? Object.keys(FLATICON_ICONS).map((name) => "avero_" + name.replaceAll("-", "_")) : [];
  const accentNames = PROFILE_ACCENT_PRESETS.map((name) => "avero_accent_" + name);
  const names = [...flaticonNames, ...accentNames];
  const alreadyPresent = names.filter((name) => byName.has(name));
  const created = [];
  const failures = [];
  for (const iconName of (flaticonUploadEnabled ? Object.keys(FLATICON_ICONS) : [])) {
    const emojiName = "avero_" + iconName.replaceAll("-", "_");
    if (byName.has(emojiName)) continue;
    try {
      const attachment = await loadIcon(iconName);
      if (attachment.length > 256000) {
        throw new Error("GIF exceeds Discord's 256 KiB emoji upload limit; re-import an optimized icon ZIP.");
      }
      const emoji = await guild.emojis.create({
        attachment,
        name: emojiName,
        reason: "Install Avero animated icon set supplied by the server owner"
      });
      created.push(emoji);
      byName.set(emojiName, emoji);
    } catch (error) {
      failures.push({ name: emojiName, message: String(error?.message ?? error).slice(0, 180) });
      break;
    }
  }
  if (!failures.length) {
    for (const [index, accentName] of PROFILE_ACCENT_PRESETS.entries()) {
      const emojiName = "avero_accent_" + accentName;
      if (byName.has(emojiName)) continue;
      try {
        const attachment = await loadAccentIcon(index, 128);
        if (attachment.length > 256000) throw new Error("Gradient accent PNG exceeds Discord's 256 KiB emoji upload limit.");
        const emoji = await guild.emojis.create({
          attachment,
          name: emojiName,
          reason: "Install Avero's original gradient profile accent emoji set"
        });
        created.push(emoji);
        byName.set(emojiName, emoji);
      } catch (error) {
        failures.push({ name: emojiName, message: String(error?.message ?? error).slice(0, 180) });
        break;
      }
    }
  }
  setServerEmojis([...byName.values()], guild.id);
  return {
    expected: names.length,
    existing: alreadyPresent.length,
    created,
    failures,
    total: byName.size,
    remaining: names.length - alreadyPresent.length - created.length
  };
}


export async function clearServerEmojis(guild) {
  if (!guild?.emojis?.fetch) throw new TypeError("A server emoji manager is required.");
  const existing = await guild.emojis.fetch();
  const averoEmojis = [...existing.values()].filter((emoji) => emoji.name?.startsWith("avero_"));
  const deleted = [];
  const failures = [];
  for (const emoji of averoEmojis) {
    try {
      await emoji.delete("Remove Avero-prefixed emojis requested by a server administrator");
      deleted.push(emoji.name);
    } catch (error) {
      failures.push({ name: emoji.name, message: String(error?.message ?? error).slice(0, 180) });
    }
  }
  const deletedNames = new Set(deleted);
  setServerEmojis([...existing.values()].filter((emoji) => !deletedNames.has(emoji.name)), guild.id);
  return { total: averoEmojis.length, deleted, failures, remaining: averoEmojis.length - deleted.length, untouched: existing.size - averoEmojis.length };
}

function response(content) {
  return { content: getFlaticonEmoji("shield", getServerEmoji("admin", "🔒")) + " " + content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
}

export const adminCommand = Object.freeze({
  data: Object.freeze({
    name: "admin",
    description: "Manage Avero global economy and this server emoji setup.",
    default_member_permissions: String(PermissionFlagsBits.ManageGuild),
    dm_permission: false,
    options: [
      {
        type: 1, name: "item", description: "Grant or remove a shop collectible.",
        options: [
          { type: 6, name: "member", description: "Member whose inventory to change.", required: true },
          { type: 3, name: "action", description: "Grant or remove ownership.", required: true, choices: ITEM_ACTION_CHOICES },
          { type: 3, name: "item", description: "Shop item to change.", required: true, autocomplete: true },
          { type: 3, name: "reason", description: "Optional audit note.", required: false, max_length: 200 }
        ]
      },
      {
        type: 1, name: "emojis", description: "Install or inspect Avero's animated icons and gradient accent emojis.",
        options: [
          { type: 3, name: "action", description: "Inspect installed icons or upload missing ones.", required: true,
            choices: [{ name: "Status", value: "status" }, { name: "Sync missing emojis", value: "sync" }, { name: "Remove Avero emojis", value: "clear-all" }] },
          { type: 3, name: "confirmation", description: "For removal, type DELETE AVERO EMOJIS exactly.", required: false, max_length: 30 }
        ]
      },
      {
        type: 1, name: "inspect", description: "Inspect a member's saved wallet and inventory records.",
        options: [
          { type: 6, name: "member", description: "Member whose economy records to inspect.", required: true }
        ]
      }

    ]
  }),
  async autocomplete(interaction) {
    if (!await isApplicationOwner(interaction)) {
      await interaction.respond([]);
      return;
    }
    const query = interaction.options.getFocused().trim().toLocaleLowerCase();
    const matches = SHOP_ITEMS.filter((item) => !item.hidden).filter((item) =>
      [item.name, item.id, item.category].join(" ").toLocaleLowerCase().includes(query)
    ).slice(0, 25);
    await interaction.respond(matches.map((item) => ({
      name: (item.name + " · " + item.id).slice(0, 100),
      value: item.id
    })));
  },
  async execute(interaction, { prisma } = {}) {
    if (!interaction.guildId || !prisma) {
      await interaction.reply(response("Admin economy controls require a server database context."));
      return;
    }
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === "emojis" && !canManageEconomy(interaction)) {
      await interaction.reply(response("You need Manage Server or Administrator permission to manage this server's emojis."));
      return;
    }
    if ((subcommand === "item" || subcommand === "inspect") && !await isApplicationOwner(interaction)) {
      await interaction.reply(response("Global economy inspection and inventory changes are restricted to the Avero application owner."));
      return;
    }
    if (subcommand === "emojis") {
      const action = interaction.options.getString("action", true);
      const guild = interaction.guild;
      if (!guild) {
        await interaction.reply(response("Emoji management is only available inside a server."));
        return;
      }
      const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
      if (!botMember?.permissions?.has(PermissionFlagsBits.ManageGuildExpressions)) {
        await interaction.reply(response("Avero needs the Manage Expressions permission to upload server emojis."));
        return;
      }
      if (action === "clear-all" && interaction.options.getString("confirmation") !== "DELETE AVERO EMOJIS") {
        await interaction.reply(response("This removes only custom emojis whose names start with avero_. Other server emojis are never touched. To proceed, select Remove Avero emojis and set confirmation to DELETE AVERO EMOJIS exactly."));
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (action === "clear-all") {
        const result = await clearServerEmojis(guild);
        await interaction.editReply(response(
          "**Avero emoji cleanup finished**\n" +
          "Deleted: **" + result.deleted.length + "/" + result.total + "**\n" +
          "Could not delete: **" + result.failures.length + "**\n" +
          "Avero emojis remaining: **" + result.remaining + "**\n" +
          "Other server emojis left untouched: **" + result.untouched + "**" +
          (result.failures.length ? "\nSome emojis may be integration-managed or otherwise unavailable to delete." : "")
        ));
        return;
      }
      if (action === "status") {
        const emojis = await guild.emojis.fetch();
        const flaticonUploadEnabled = process.env.AVERO_FLATICON_EMOJI_UPLOAD_ENABLED === "true";
        const expectedAnimated = flaticonUploadEnabled
          ? Object.keys(FLATICON_ICONS).map((name) => "avero_" + name.replaceAll("-", "_"))
          : [];
        const expectedAccents = PROFILE_ACCENT_PRESETS.map((name) => "avero_accent_" + name);
        const expected = [...expectedAnimated, ...expectedAccents];
        const installed = expected.filter((name) => emojis.some((emoji) => emoji.name === name));
        const animatedServerCount = emojis.filter((emoji) => emoji.animated).size;
        const averoAnimatedCount = emojis.filter((emoji) => expectedAnimated.includes(emoji.name) && emoji.animated).size;
        const accentCount = emojis.filter((emoji) => expectedAccents.includes(emoji.name)).size;
        const otherAnimatedCount = Math.max(0, animatedServerCount - averoAnimatedCount);
        await interaction.editReply(response(
          getFlaticonEmoji("analytics", "📊") + " **Avero emoji status**\n" +
          "Installed: **" + installed.length + "/" + expected.length + "**\n" +
          "Animated icons: **" + (flaticonUploadEnabled ? averoAnimatedCount + "/" + expectedAnimated.length : "disabled") + "**\n" +
          "Gradient accent PNGs: **" + accentCount + "/" + expectedAccents.length + "**\n" +
          "Missing: **" + (expected.length - installed.length) + "**\n" +
          "Other server animated emojis: **" + otherAnimatedCount + "**\n" +
          "Existing server emojis are left untouched."
        ));
        return;
      }
      const flaticonUploadEnabled = process.env.AVERO_FLATICON_EMOJI_UPLOAD_ENABLED === "true";
      const result = await syncFlaticonEmojis(guild);
      const failure = result.failures[0];
      await interaction.editReply(response(
        getFlaticonEmoji("refresh", "🔄") + " **Avero emoji sync**\n" +
        "Already installed: **" + result.existing + "**\n" +
        "Uploaded now: **" + result.created.length + "**\n" +
        "Still missing: **" + result.remaining + "**" +
        (failure ? "\nStopped at **" + failure.name + "**: " + failure.message : "") +
        (result.remaining === 0 ? "\nAll enabled Avero emojis are installed." : "\nNo existing emojis were deleted.") + (flaticonUploadEnabled ? "" : "\nFlaticon GIF uploads are disabled until third-party redistribution permission is confirmed.")
      ));
      return;
    }
    const target = interaction.options.getUser("member", true);
    const reason = interaction.options.getString("reason") ?? null;

    if (subcommand === "inspect") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const [accounts, purchases] = await Promise.all([
        prisma.currencyAccount.findMany({
          where: { userId: target.id },
          select: { guildId: true, balance: true, gemBalance: true, updatedAt: true }
        }),
        prisma.currencyPurchase.findMany({
          where: { userId: target.id },
          select: { guildId: true, itemId: true, purchasedAt: true }
        })
      ]);
      const globalAccount = accounts.find((account) => account.guildId === "__avero_global__");
      const globalItems = purchases.filter((item) => item.guildId === "__avero_global__");
      const legacyWallets = accounts.filter((account) => account.guildId !== "__avero_global__");
      const legacyItems = purchases.filter((item) => item.guildId !== "__avero_global__");
      const updated = globalAccount?.updatedAt
        ? new Date(globalAccount.updatedAt).toISOString().replace("T", " ").slice(0, 16) + " UTC"
        : "no global wallet row";
      await interaction.editReply(response(
        "**Economy records · " + target.username + "**\n" +
        "Global wallet: **" + getFlaticonEmoji("bank", getServerEmoji("coin", "🪙")) + " " + (globalAccount?.balance ?? 0).toLocaleString("en-US") + "** coins · **" +
        getFlaticonEmoji("gem-donation", getServerEmoji("gem-currency", "◆")) + " " + (globalAccount?.gemBalance ?? 0).toLocaleString("en-US") + "** gems\n" +
        "Global inventory items: **" + globalItems.length + "**\n" +
        "Legacy wallet rows: **" + legacyWallets.length + "** · Legacy inventory rows: **" + legacyItems.length + "**\n" +
        "Global wallet last updated: **" + updated + "**\n" +
        (globalAccount || globalItems.length
          ? "Global economy records exist in the active database."
          : "No global economy records exist in the active database.") +
        ((legacyWallets.length || legacyItems.length)
          ? "\nLegacy-scoped records were found. Do not delete them; they may be recoverable."
          : "")
      ));
      return;
    }

    if (subcommand === "item") {
      const action = interaction.options.getString("action", true);
      const itemId = interaction.options.getString("item", true);
      const item = SHOP_ITEMS.find((candidate) => candidate.id === itemId);
      if (!item) {
        await interaction.reply(response("That item is not in the Avero shop."));
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const result = await adjustAdminInventory(
        prisma, interaction.guildId, target.id, interaction.user.id, item.id, action, reason
      );
      if (!result.updated) {
        await interaction.editReply(response(result.reason === "already_owned"
          ? target.username + " already owns " + item.name + "."
          : target.username + " does not own " + item.name + "."));
        return;
      }
      await interaction.editReply(response(
        (action === "grant" ? "Granted " : "Removed ") + item.name + " " +
        (action === "grant" ? "to " : "from ") + target.username + ". This action was recorded."
      ));
      return;
    }

  }
});
