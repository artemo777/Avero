import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from "discord.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import { getCurrencyAccount, getCurrencyPurchases, getCurrencyStats } from "../../db/currency-repository.js";
import { equipMemberTitle, getMemberTitles, purchaseMemberTitle, unlockMemberTitle } from "../../db/title-repository.js";
import { buildCollectionSetProgress } from "../collection-sets.js";
import { getEligibleMilestoneTitles, TITLE_CATALOG } from "../title-catalog.js";
import { getServerEmoji, getFlaticonEmoji } from "../../../averoui/server-emojis.js";


async function syncMilestoneTitles(prisma, guildId, userId, stats, purchases) {
  const itemIds = [...new Set(purchases.map((purchase) => purchase.itemId))];
  const completedSets = buildCollectionSetProgress(itemIds).filter((set) => set.complete).length;
  const eligible = getEligibleMilestoneTitles(stats, completedSets);
  const results = await Promise.all(eligible.map((title) =>
    unlockMemberTitle(prisma, guildId, userId, title.id, "milestone")
  ));
  return results.filter((result) => result.unlocked).map((result) => result.title.titleId);
}

export async function renderTitlesPage(prisma, guildId, user, controlUserId, page = 0) {
  const [stats, purchases, account] = await Promise.all([
    getCurrencyStats(prisma, guildId, user.id),
    getCurrencyPurchases(prisma, guildId, user.id),
    getCurrencyAccount(prisma, guildId, user.id)
  ]);
  const setProgress = buildCollectionSetProgress([...new Set(purchases.map((purchase) => purchase.itemId))]);
  const collectionSetStats = Object.fromEntries(
    setProgress.map((set) => ["collectionSet:" + set.id, Number(set.complete)])
  );
  const milestoneStats = { ...stats, dailyStreak: account?.dailyStreak ?? 0, ...collectionSetStats };
  const newlyUnlocked = await syncMilestoneTitles(prisma, guildId, user.id, milestoneStats, purchases);
  const [owned, profile] = await Promise.all([
    getMemberTitles(prisma, guildId, user.id),
    prisma.memberProfile.findUnique({
      where: { guildId_userId: { guildId: "__avero_global__", userId: user.id } }
    })
  ]);
  const ownedIds = new Set(owned.map((entry) => entry.titleId));
  const unlockedLines = TITLE_CATALOG.filter((title) => ownedIds.has(title.id))
    .map((title) => (profile?.equippedTitleId === title.id ? "▶ " : "• ") + "**" + title.name + "**" + (title.price ? " · shop" : " · earned"));
  const lockedLines = TITLE_CATALOG.filter((title) => !ownedIds.has(title.id))
    .map((title) => {
      if (title.price) return "◇ **" + title.name + "** · " + getServerEmoji("coin", "🪙") + " " + title.price.toLocaleString("en-US") + " coins";
      const current = title.unlock.stat === "completedSets" ? buildCollectionSetProgress([...new Set(purchases.map((purchase) => purchase.itemId))]).filter((set) => set.complete).length : (milestoneStats[title.unlock.stat] ?? 0);
      return "◇ **" + title.name + "** · " + Math.min(current, title.unlock.target) + "/" + title.unlock.target + " · " + title.description;
    });
  const allLines = TITLE_CATALOG.map((title) => {
    if (ownedIds.has(title.id)) return (profile?.equippedTitleId === title.id ? "▶ " : "• ") + "**" + title.name + "**" + (title.price ? " · shop" : " · earned");
    if (title.price) return "◇ **" + title.name + "** · " + getServerEmoji("coin", "🪙") + " " + title.price.toLocaleString("en-US") + " coins";
    const current = title.unlock.stat === "completedSets" ? buildCollectionSetProgress([...new Set(purchases.map((purchase) => purchase.itemId))]).filter((set) => set.complete).length : (milestoneStats[title.unlock.stat] ?? 0);
    return "◇ **" + title.name + "** · " + Math.min(current, title.unlock.target) + "/" + title.unlock.target + " · " + title.description;
  });
  const pageSize = 7;
  const pageCount = Math.max(1, Math.ceil(allLines.length / pageSize));
  const currentPage = Math.min(Math.max(Number.isInteger(page) ? page : 0, 0), pageCount - 1);
  const pageLines = allLines.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const description = [
    newlyUnlocked.length ? "✨ Just unlocked: " + newlyUnlocked.map((id) => TITLE_CATALOG.find((title) => title.id === id)?.name).filter(Boolean).join(", ") : null,
    "**Titles · owned and locked**",
    pageLines.join("\n")
  ].filter((line) => line !== null).join("\n");
  const buttons = pageCount > 1 ? [
    { customId: "avero|" + controlUserId + "|titles_page|" + Math.max(0, currentPage - 1), label: "← Previous", disabled: currentPage === 0 },
    { customId: "avero|" + controlUserId + "|titles_page|" + Math.min(pageCount - 1, currentPage + 1), label: "Next →", disabled: currentPage === pageCount - 1 }
  ] : [];
  return gamePayload(createGamePanel({
    title: getFlaticonEmoji("identity-card", "▣") + " " + user.username + "'s titles",
    eyebrow: "PROFILE TITLES",
    description,
    buttons,
    footer: "USE /TITLES TO BUY OR EQUIP • GLOBAL PROFILE • PAGE " + (currentPage + 1) + "/" + pageCount,
    separators: true
  }));
}

export const titlesCommand = Object.freeze({
  data: Object.freeze({
    name: "titles",
    description: "Unlock, buy and equip your Avero profile title.",
    options: [
      {
        type: 3,
        name: "action",
        description: "What do you want to do?",
        required: false,
        choices: [
          { name: "View titles", value: "view" },
          { name: "Buy a title", value: "buy" },
          { name: "Equip a title", value: "equip" },
          { name: "Remove equipped title", value: "unequip" }
        ]
      },
      {
        type: 3,
        name: "title",
        description: "Title to buy or equip.",
        required: false,
        autocomplete: true
      }
    ]
  }),
  async autocomplete(interaction) {
    const query = interaction.options.getFocused().trim().toLocaleLowerCase();
    const matches = TITLE_CATALOG.filter((title) =>
      [title.name, title.id].join(" ").toLocaleLowerCase().includes(query)
    ).slice(0, 25);
    await interaction.respond(matches.map((title) => ({
      name: title.name.slice(0, 100),
      value: title.id
    })));
  },
  async execute(interaction, { prisma, settings } = {}) {
    if (!prisma) throw new Error("Titles command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Titles are available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }

    const action = interaction.options.getString("action") ?? "view";
    const titleId = interaction.options.getString("title");
    const selected = TITLE_CATALOG.find((title) => title.id === titleId);
    if (action !== "view" && action !== "unequip" && !selected) {
      await interaction.reply({ content: "Choose a title from the list.", flags: MessageFlags.Ephemeral });
      return;
    }

    if (action === "buy") {
      if (settings?.currencyEnabled === false) {
        await interaction.reply({ content: "Currency is paused by this server's admins. Title purchases are unavailable right now.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (!selected.price) {
        await interaction.reply({ content: "That title is earned through a milestone, not bought.", flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
      const result = await purchaseMemberTitle(prisma, interaction.guildId, interaction.user.id, selected.id, selected.price);
      const message = result.purchased
        ? "Unlocked **" + selected.name + "** for **" + getServerEmoji("coin", "🪙") + " " + selected.price.toLocaleString("en-US") + " coins**."
        : result.reason === "owned"
          ? "You already own **" + selected.name + "**."
          : "You need **" + getServerEmoji("coin", "🪙") + " " + selected.price.toLocaleString("en-US") + " coins**. Your balance is **" + getServerEmoji("coin", "🪙") + " " + (result.account?.balance ?? 0).toLocaleString("en-US") + "**.";
      await interaction.editReply({
        ...gamePayload(createGamePanel({
          title: getFlaticonEmoji("trophy", "🏆") + " Title shop",
          eyebrow: "PROFILE TITLES",
          description: message,
          footer: "VIRTUAL COINS ONLY · NO CASH VALUE"
        })),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    if (action === "equip") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const result = await equipMemberTitle(prisma, interaction.guildId, interaction.user.id, selected.id);
      await interaction.editReply({
        content: result.equipped ? "Your profile title is now **" + selected.name + "**." : "Unlock that title before equipping it.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (action === "unequip") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await equipMemberTitle(prisma, interaction.guildId, interaction.user.id, null);
      await interaction.editReply({ content: "Your profile title has been removed.", flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply(await renderTitlesPage(prisma, interaction.guildId, interaction.user, interaction.user.id));

  }
});
