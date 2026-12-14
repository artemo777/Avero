import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from "discord.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import { getServerEmoji, getFlaticonEmoji } from "../../../averoui/server-emojis.js";
import { getCurrencyAccount, getCurrencyPurchases, getCurrencyStats } from "../../db/currency-repository.js";
import { ACHIEVEMENT_BADGES, syncAchievementBadges } from "../achievement-badges.js";
import { SHOP_ITEMS } from "../shop-catalog.js";
import { buildCollectionSetProgress } from "../collection-sets.js";

function buildAchievements(metrics) {
  return ACHIEVEMENT_BADGES.map((badge) => ({
    ...badge,
    progress: Math.min(Number(metrics[badge.metric] ?? 0), badge.target),
    complete: Number(metrics[badge.metric] ?? 0) >= badge.target
  }));
}

export async function renderAchievementsPage(prisma, guildId, target, controlUserId, page = 0) {
  const [stats, purchases, account] = await Promise.all([
    getCurrencyStats(prisma, guildId, target.id),
    getCurrencyPurchases(prisma, guildId, target.id),
    getCurrencyAccount(prisma, guildId, target.id)
  ]);
  const currentCatalogIds = new Set(SHOP_ITEMS.filter((item) => !item.hidden).map((item) => item.id));
  const ownedItemIds = [...new Set(purchases.map((purchase) => purchase.itemId))];
  const ownedCount = ownedItemIds.filter((itemId) => currentCatalogIds.has(itemId)).length;
  const collectionSets = buildCollectionSetProgress(ownedItemIds);
  const metrics = {
    ...stats,
    dailyStreak: account?.dailyStreak ?? 0,
    ownedCount,
    completedSets: collectionSets.filter((set) => set.complete).length
  };
  const achievements = buildAchievements(metrics);
  await syncAchievementBadges(prisma, target.id, metrics);
  const unlocked = achievements.filter((achievement) => achievement.progress >= achievement.target).length;
  const pageSize = 7;
  const pageCount = Math.max(1, Math.ceil(achievements.length / pageSize));
  const currentPage = Math.min(Math.max(Number.isInteger(page) ? page : 0, 0), pageCount - 1);
  const pageItems = achievements.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const sections = pageItems.map((achievement) => {
    const complete = achievement.progress >= achievement.target;
    const progress = Math.min(achievement.progress, achievement.target);
    return (complete ? getFlaticonEmoji("award", getServerEmoji("bughunter", "🏅")) + " " : getServerEmoji("bullet", "◇") + " ") + "**" + achievement.name + "**\n" + achievement.description + "\n" +
      (complete ? getFlaticonEmoji("verified-badge", getServerEmoji("check", "✓")) + " **Unlocked · " + achievement.name + " badge added to your collection**" : "**Progress:** " + progress.toLocaleString("en-US") + " / " + achievement.target.toLocaleString("en-US"));
  });
  const buttons = pageCount > 1 ? [
    { customId: "avero|" + controlUserId + "|achievements_page|" + target.id + ":" + Math.max(0, currentPage - 1), label: "← Previous", disabled: currentPage === 0 },
    { customId: "avero|" + controlUserId + "|achievements_page|" + target.id + ":" + Math.min(pageCount - 1, currentPage + 1), label: "Next →", disabled: currentPage === pageCount - 1 }
  ] : [];
  return {
    ...gamePayload(createGamePanel({
      title: getFlaticonEmoji("trophy", getServerEmoji("crown", "🏆")) + " " + target.username + "'s achievements",
      eyebrow: getFlaticonEmoji("sparkle-burst", getServerEmoji("celebration", "✨")) + " MILESTONES",
      description: "**" + unlocked + " / " + achievements.length + " unlocked** · Global milestones\nCosmetic progress only · virtual coins have no cash value.",
      sections,
      buttons,
      color: unlocked === achievements.length ? 0x2DD4BF : undefined,
      footer: "AVERO ACHIEVEMENTS • GLOBAL PROGRESS",
      separators: true
    })),
    allowedMentions: { parse: [] }
  };
}

export const achievementsCommand = Object.freeze({
  data: Object.freeze({
    name: "achievements",
    description: "Check your milestones and collection progress.",
    options: [{
      type: 6,
      name: "member",
      description: "Member whose achievements you want to view.",
      required: false
    }]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Achievements command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({
        content: "Achievements are available inside a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }
    const target = interaction.options.getUser("member") ?? interaction.user;
    await interaction.deferReply();
    await interaction.editReply(await renderAchievementsPage(prisma, interaction.guildId, target, interaction.user.id));
  }
});
