export const ACHIEVEMENT_BADGES = Object.freeze([
  { id: "badge_first_shift", name: "First Shift", description: "Complete your first career shift.", emoji: "🌱", icon: "🌱", colors: [0x39c987, 0x16745d], rarity: "COMMON", metric: "workShifts", target: 1 },
  { id: "badge_steady_hands", name: "Steady Hands", description: "Complete 10 career shifts.", emoji: "⚙️", icon: "⚙️", colors: [0x7f9db8, 0x324d6d], rarity: "UNCOMMON", metric: "workShifts", target: 10 },
  { id: "badge_master_crafter", name: "Master Crafter", description: "Complete 50 career shifts.", emoji: "🛠️", icon: "🛠️", colors: [0xf0a34a, 0x8b4526], rarity: "EPIC", metric: "workShifts", target: 50 },
  { id: "badge_first_expedition", name: "First Expedition", description: "Complete your first scavenging run.", emoji: "🧭", icon: "🧭", colors: [0x54c8d8, 0x1b5b79], rarity: "COMMON", metric: "scavenges", target: 1 },
  { id: "badge_trail_mapper", name: "Trail Mapper", description: "Complete 10 scavenging runs.", emoji: "🗺️", icon: "🗺️", colors: [0x66bd91, 0x286b56], rarity: "UNCOMMON", metric: "scavenges", target: 10 },
  { id: "badge_pathfinder", name: "Pathfinder", description: "Complete 50 scavenging runs.", emoji: "🥾", icon: "🥾", colors: [0x9bba5a, 0x3f6736], rarity: "EPIC", metric: "scavenges", target: 50 },
  { id: "badge_first_game", name: "Player One", description: "Play your first recorded game.", emoji: "🎮", icon: "🎮", colors: [0x5d9bff, 0x293f9b], rarity: "COMMON", metric: "gamesPlayed", target: 1 },
  { id: "badge_regular", name: "Arcade Regular", description: "Play 10 recorded game rounds.", emoji: "🕹️", icon: "🕹️", colors: [0x9d72ff, 0x4c32a4], rarity: "UNCOMMON", metric: "gamesPlayed", target: 10 },
  { id: "badge_duelist", name: "Duelist", description: "Win 5 recorded game rounds.", emoji: "♞", icon: "♞", colors: [0x72a9dc, 0x304f91], rarity: "RARE", metric: "gameWins", target: 5 },
  { id: "badge_champion", name: "Champion", description: "Win 25 recorded game rounds.", emoji: "🏆", icon: "🏆", colors: [0xffc64a, 0x9a4f20], rarity: "LEGENDARY", metric: "gameWins", target: 25 },
  { id: "badge_first_find", name: "First Find", description: "Add your first collectible to your collection.", emoji: "💎", icon: "💎", colors: [0x66dcf5, 0x3052c5], rarity: "COMMON", metric: "ownedCount", target: 1 },
  { id: "badge_curator", name: "Curator", description: "Collect 10 different items.", emoji: "🎨", icon: "🎨", colors: [0xe47acb, 0x7a3d9d], rarity: "RARE", metric: "ownedCount", target: 10 },
  { id: "badge_archive_keeper", name: "Archive Keeper", description: "Complete one collection set.", emoji: "📜", icon: "📜", colors: [0xe0b66a, 0x80522d], rarity: "EPIC", metric: "completedSets", target: 1 },
  { id: "badge_collection_master", name: "Collection Master", description: "Complete all three collection sets.", emoji: "🗝️", icon: "🗝️", colors: [0xd5a7ff, 0x6439a6], rarity: "MYTHIC", metric: "completedSets", target: 3 },
  { id: "badge_coin_maker", name: "Coin Maker", description: "Earn 1,000 virtual coins over time.", emoji: "🪙", icon: "🪙", colors: [0xffd35a, 0x9b6b1d], rarity: "UNCOMMON", metric: "lifetimeEarned", target: 1000 },
  { id: "badge_treasurer", name: "Treasurer", description: "Earn 10,000 virtual coins over time.", emoji: "💰", icon: "💰", colors: [0xffd35a, 0x8c4c18], rarity: "LEGENDARY", metric: "lifetimeEarned", target: 10000 },
  { id: "badge_big_spender", name: "Big Spender", description: "Spend 1,000 virtual coins on Avero activities.", emoji: "🎟️", icon: "🎟️", colors: [0xf58d65, 0x873c57], rarity: "EPIC", metric: "lifetimeSpent", target: 1000 },
  { id: "badge_first_daily", name: "Daily Spark", description: "Claim your first daily reward.", emoji: "☀️", icon: "☀️", colors: [0xffd76a, 0xb85d2a], rarity: "COMMON", metric: "dailyClaims", target: 1 },
  { id: "badge_week_streak", name: "Week Keeper", description: "Reach a seven-day daily streak.", emoji: "🔥", icon: "🔥", colors: [0xff9a4b, 0xb63c2f], rarity: "RARE", metric: "dailyStreak", target: 7 },
  { id: "badge_month_streak", name: "Monthly Legend", description: "Reach a 30-day daily streak.", emoji: "🌟", icon: "🌟", colors: [0xffd65c, 0x9d4c95], rarity: "LEGENDARY", metric: "dailyStreak", target: 30 },
  { id: "badge_daily_veteran", name: "Daily Veteran", description: "Claim 30 daily rewards.", emoji: "🌙", icon: "🌙", colors: [0x9c9bff, 0x394b93], rarity: "EPIC", metric: "dailyClaims", target: 30 },
  { id: "badge_scavenge_veteran", name: "Field Veteran", description: "Complete 100 scavenging runs.", emoji: "🦉", icon: "🦉", colors: [0x8db7a2, 0x355d68], rarity: "MYTHIC", metric: "scavenges", target: 100 },
  { id: "badge_vault_victor", name: "Vault Victor", description: "Win 10 Vault rounds.", emoji: "🔐", icon: "🔐", colors: [0x75b8ff, 0x334a94], rarity: "EPIC", metric: "vaultWins", target: 10 },
  { id: "badge_precision", name: "Precision Player", description: "Win 10 Rock Paper Scissors rounds.", emoji: "🎯", icon: "🎯", colors: [0xff7777, 0x9b304f], rarity: "EPIC", metric: "rpsWins", target: 10 },
  { id: "badge_guess_master", name: "Guess Master", description: "Win 25 number-guessing rounds.", emoji: "🔮", icon: "🔮", colors: [0xb78bff, 0x503b9a], rarity: "MYTHIC", metric: "guessWins", target: 25 }
]);

export const ACHIEVEMENT_BADGE_IDS = new Set(ACHIEVEMENT_BADGES.map((badge) => badge.id));

export function getUnlockedAchievementBadges(metrics = {}) {
  return ACHIEVEMENT_BADGES.filter((badge) => Number(metrics[badge.metric] ?? 0) >= badge.target);
}

export async function syncAchievementBadges(prisma, userId, metrics = {}) {
  const unlocked = getUnlockedAchievementBadges(metrics);
  if (!unlocked.length) return [];
  const guildId = "__avero_global__";
  const persist = async (tx) => {
    const ids = unlocked.map((badge) => badge.id);
    if (typeof tx.memberTitle.findMany === "function" && typeof tx.memberTitle.create === "function") {
      const existing = await tx.memberTitle.findMany({
        where: { guildId, userId, titleId: { in: ids } },
        select: { titleId: true }
      });
      const existingIds = new Set(existing.map((entry) => entry.titleId));
      for (const badge of unlocked) {
        if (existingIds.has(badge.id)) continue;
        const where = { guildId_userId_titleId: { guildId, userId, titleId: badge.id } };
        const data = { guildId, userId, titleId: badge.id, source: "achievement_badge" };
        if (typeof tx.memberTitle.upsert === "function") {
          await tx.memberTitle.upsert({ where, create: data, update: {} });
        } else {
          await tx.memberTitle.create({ data });
        }
      }
      return;
    }
    for (const badge of unlocked) {
      const where = { guildId_userId_titleId: { guildId, userId, titleId: badge.id } };
      const create = { guildId, userId, titleId: badge.id, source: "achievement_badge" };
      if (typeof tx.memberTitle.upsert === "function") {
        await tx.memberTitle.upsert({ where, create, update: {} });
      } else {
        const existing = await tx.memberTitle.findUnique?.({ where });
        if (!existing) await tx.memberTitle.create({ data: create });
      }
    }
  };
  if (typeof prisma.$transaction === "function") await prisma.$transaction(persist);
  else await persist(prisma);
  return unlocked;
}
