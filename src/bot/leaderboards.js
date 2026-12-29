import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags,
  SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder, ThumbnailBuilder, parseEmoji
} from "discord.js";
import { THEME } from "../../averoui/index.js";
import { getFlaticonEmoji, getServerEmoji } from "../../averoui/server-emojis.js";
import { SHOP_ITEMS } from "./shop-catalog.js";
import { buildCollectionSetProgress } from "./collection-sets.js";

const GLOBAL_SCOPE_ID = "__avero_global__";
const PAGE_SIZE = 10;
const GAME_TYPES = [
  "guess_win_play", "guess_win", "guess_loss",
  "rps_win", "rps_loss", "rps_tie",
  "vault_win", "vault_loss", "coinflip_win", "coinflip_loss",
  "mine_play", "pick3_play", "pattern_forge_play", "pattern_forge_round"
];
const WIN_TYPES = ["guess_win_play", "guess_win", "rps_win", "vault_win", "coinflip_win", "pattern_forge_round"];

export const LEADERBOARD_CATEGORIES = Object.freeze({
  money: Object.freeze({ label: "Richest Members", emoji: "coin", metric: "coins" }),
  shifts: Object.freeze({ label: "Most Shifts", emoji: "work", metric: "lifetime shifts" }),
  played: Object.freeze({ label: "Games Played", emoji: "game", metric: "games played" }),
  wins: Object.freeze({ label: "Most Game Wins", emoji: "win", metric: "wins" }),
  achievements: Object.freeze({ label: "Achievements Earned", emoji: "badge", metric: "achievements" }),
  pattern: Object.freeze({ label: "Pattern Forge Rounds", emoji: "game", metric: "correct pattern rounds" })
});

function achievementCount(stats, ownedIds) {
  const catalogIds = new Set(SHOP_ITEMS.map((item) => item.id));
  const ownedCount = [...ownedIds].filter((id) => catalogIds.has(id)).length;
  const sets = buildCollectionSetProgress([...ownedIds]);
  const complete = (id) => Number(Boolean(sets.find((set) => set.id === id)?.complete));
  const milestones = [
    [stats.workShifts, 1],
    [stats.scavenges, 1],
    [stats.gamesPlayed, 10],
    [stats.gameWins, 5],
    [ownedCount, 1],
    [ownedCount, 3],
    [ownedCount, SHOP_ITEMS.length],
    [stats.lifetimeEarned, 1000],
    [stats.lifetimeSpent, 1000],
    [complete("archive-protocol"), 1],
    [complete("neon-circuit"), 1],
    [complete("moonlit-relics"), 1]
  ];
  return milestones.filter(([progress, target]) => progress >= target).length;
}

export async function getLeaderboardEntries(prisma, category) {
  if (!Object.hasOwn(LEADERBOARD_CATEGORIES, category)) throw new RangeError("Choose a valid Avero leaderboard category.");

  if (category === "money") {
    const rows = await prisma.currencyAccount.findMany({
      where: { guildId: GLOBAL_SCOPE_ID, balance: { gt: 0 } },
      select: { userId: true, balance: true },
      orderBy: [{ balance: "desc" }, { userId: "asc" }]
    });
    return rows.map((row) => ({ userId: row.userId, score: row.balance }));
  }

  if (category === "shifts") {
    const rows = await prisma.memberJob.findMany({
      where: { guildId: GLOBAL_SCOPE_ID, careerShifts: { gt: 0 } },
      select: { userId: true, careerShifts: true },
      orderBy: [{ careerShifts: "desc" }, { userId: "asc" }]
    });
    return rows.map((row) => ({ userId: row.userId, score: row.careerShifts }));
  }

  const [transactions, purchases] = await Promise.all([
    prisma.currencyTransaction.groupBy({
      by: ["userId", "type"],
      where: { guildId: GLOBAL_SCOPE_ID, currency: "coins" },
      _count: { _all: true },
      _sum: { amount: true }
    }),
    category === "achievements"
      ? prisma.currencyPurchase.groupBy({
          by: ["userId", "itemId"],
          where: { guildId: GLOBAL_SCOPE_ID },
          _count: { _all: true }
        })
      : Promise.resolve([])
  ]);

  const statsByUser = new Map();
  for (const row of transactions) {
    const userId = row.userId;
    if (!statsByUser.has(userId)) statsByUser.set(userId, {
      lifetimeEarned: 0, lifetimeSpent: 0, workShifts: 0, scavenges: 0,
      gamesPlayed: 0, gameWins: 0, patternRounds: 0
    });
    const stats = statsByUser.get(userId);
    const count = row._count?._all ?? 0;
    const amount = row._sum?.amount ?? 0;
    stats.lifetimeEarned += Math.max(0, amount);
    stats.lifetimeSpent += Math.max(0, -amount);
    if (row.type === "work" || row.type === "work_shift") stats.workShifts += count;
    if (row.type === "scavenge") stats.scavenges += count;
    if (GAME_TYPES.includes(row.type)) stats.gamesPlayed += count;
    if (WIN_TYPES.includes(row.type)) stats.gameWins += count;
    if (row.type === "pattern_forge_round") stats.patternRounds += count;
  }

  if (category === "pattern") {
    return [...statsByUser.entries()]
      .map(([userId, stats]) => ({ userId, score: stats.patternRounds }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.userId.localeCompare(b.userId));
  }

  if (category === "played" || category === "wins") {
    return [...statsByUser.entries()]
      .map(([userId, stats]) => ({ userId, score: category === "played" ? stats.gamesPlayed : stats.gameWins }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.userId.localeCompare(b.userId));
  }

  const ownedByUser = new Map();
  for (const row of purchases) {
    if (!ownedByUser.has(row.userId)) ownedByUser.set(row.userId, new Set());
    ownedByUser.get(row.userId).add(row.itemId);
  }
  const userIds = new Set([...statsByUser.keys(), ...ownedByUser.keys()]);
  return [...userIds]
    .map((userId) => ({
      userId,
      score: achievementCount(
        statsByUser.get(userId) ?? { lifetimeEarned: 0, lifetimeSpent: 0, workShifts: 0, scavenges: 0, gamesPlayed: 0, gameWins: 0 },
        ownedByUser.get(userId) ?? new Set()
      )
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.userId.localeCompare(b.userId));
}

function formatScore(score, category) {
  if (category === "money") return score.toLocaleString("en-US") + " coins";
  if (category === "shifts") return score.toLocaleString("en-US") + " shifts";
  if (category === "played") return score.toLocaleString("en-US") + " games";
  if (category === "wins") return score.toLocaleString("en-US") + " wins";
  if (category === "pattern") return score.toLocaleString("en-US") + " rounds";
  return score.toLocaleString("en-US") + " / 12";
}

export function nextLeaderboardCategory(category) {
  const keys = Object.keys(LEADERBOARD_CATEGORIES);
  const index = keys.indexOf(category);
  return keys[(index + 1 + keys.length) % keys.length];
}

export async function renderLeaderboardPage(prisma, category, viewerId, page = 0, brandIconUrl = null) {
  if (!Object.hasOwn(LEADERBOARD_CATEGORIES, category)) category = "money";
  const entries = await getLeaderboardEntries(prisma, category);
  const pageCount = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const currentPage = Math.min(Math.max(Number.isInteger(page) ? page : 0, 0), pageCount - 1);
  const start = currentPage * PAGE_SIZE;
  const pageEntries = entries.slice(start, start + PAGE_SIZE);
  const config = LEADERBOARD_CATEGORIES[category];
  const lines = pageEntries.length
    ? pageEntries.map((entry, index) => {
        const rank = start + index + 1;
        const scoreIcon = getServerEmoji(config.emoji, "");
        const you = entry.userId === viewerId ? "  **YOU**" : "";
        return "**" + rank + ".**  <@" + entry.userId + ">  —  " +
          "**" + (scoreIcon ? scoreIcon + " " : "") + formatScore(entry.score, category) + "**" + you;
      })
    : ["No rankings yet. Be the first to make the board."];

  const container = new ContainerBuilder().setAccentColor(THEME.colors.primary);
  const header = new SectionBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      "## " + (getServerEmoji(config.emoji, "") ? getServerEmoji(config.emoji, "") + " " : "") + config.label +
      "\n-# GLOBAL AVERO LEADERBOARD · LIVE RANKINGS"
    )
  );
  if (typeof brandIconUrl === "string" && /^https:\/\/.+/i.test(brandIconUrl)) {
    const thumbnail = new ThumbnailBuilder().setURL(brandIconUrl);
    // Discord's Dec 17 thumbnail sizing field is not exposed by every
    // discord.js 14 builder version yet, so preserve it in the serialized data.
    if (typeof thumbnail.setSize === "function") thumbnail.setSize(3);
    else thumbnail.data.size = 3; // Medium (fixed square size)
    header.setThumbnailAccessory(thumbnail);
  }
  container.addSectionComponents(header);
  container.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
  );
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(lines.join("\n"))
  );
  container.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
  );
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      "-# PAGE " + (currentPage + 1) + " / " + pageCount +
      "  ·  " + entries.length + " MEMBERS  ·  " + config.metric.toUpperCase()
    )
  );

  const id = "avero|" + viewerId + "|leaderboard_";
  const makeControl = (action, payload, iconName, label, disabled = false) => {
    const button = new ButtonBuilder()
      .setCustomId(id + action + (payload ? "|" + payload : ""))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled);
    const customEmoji = parseEmoji(getFlaticonEmoji(iconName, ""));
    if (customEmoji?.id) button.setEmoji(customEmoji);
    else button.setLabel(label);
    return button;
  };
  container.addActionRowComponents(new ActionRowBuilder().addComponents(
    makeControl("prev", category + ":" + Math.max(0, currentPage - 1), "chevrons-left", "Prev", currentPage === 0),
    makeControl("category", category, "grid", "Category"),
    makeControl("next", category + ":" + Math.min(pageCount - 1, currentPage + 1), "chevrons-right", "Next", currentPage === pageCount - 1),
    makeControl("info", "", "lightbulb", "Info")
  ));
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: [] }
  };
}
