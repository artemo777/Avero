export const DEFAULT_REPUTATION_DAILY_LIMIT = 3;
export const MAX_REPUTATION_DAILY_LIMIT = 50;
export const REPUTATION_REASON_MAX_LENGTH = 180;

export function calculateReputation(positive = 0, negative = 0) {
  const up = Math.max(0, Number(positive) || 0);
  const down = Math.max(0, Number(negative) || 0);
  return Object.freeze({ positive: up, negative: down, net: up - down });
}

export function resolveReputationDailyLimit(settings, member, userId) {
  const rules = Array.isArray(settings?.roleBonusRules) ? settings.roleBonusRules : [];
  const userRule = rules.find((rule) => rule.userId === userId && Number.isSafeInteger(rule.voteLimit));
  if (userRule) return Math.max(DEFAULT_REPUTATION_DAILY_LIMIT, Math.min(MAX_REPUTATION_DAILY_LIMIT, userRule.voteLimit));
  const roles = member?.roles?.cache?.keys
    ? [...member.roles.cache.keys()]
    : Array.isArray(member?.roles) ? member.roles : [];
  const roleLimits = rules
    .filter((rule) => rule.roleId && roles.includes(rule.roleId) && Number.isSafeInteger(rule.voteLimit))
    .map((rule) => rule.voteLimit);
  return Math.max(DEFAULT_REPUTATION_DAILY_LIMIT, ...roleLimits.map((limit) =>
    Math.min(MAX_REPUTATION_DAILY_LIMIT, limit)
  ));
}

export function getReputationDayWindow(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

export async function getReputationSummary(prisma, guildId, userId) {
  const grouped = await prisma.reputationVote.groupBy({
    by: ["value"],
    where: { guildId, receiverId: userId, reversedAt: null },
    _count: { _all: true }
  });
  const positive = grouped.find((row) => row.value > 0)?._count._all ?? 0;
  const negative = grouped.find((row) => row.value < 0)?._count._all ?? 0;
  return { ...calculateReputation(positive, negative), total: positive + negative };
}

export async function giveReputation(prisma, {
  guildId, giverId, receiverId, value, reason = null, now = new Date(),
  dailyLimit = DEFAULT_REPUTATION_DAILY_LIMIT
}) {
  if (!guildId || !giverId || !receiverId) throw new TypeError("A server, giver, and recipient are required.");
  if (giverId === receiverId) throw new RangeError("You cannot give reputation to yourself.");
  if (value !== 1 && value !== -1) throw new RangeError("Reputation must be positive or negative.");
  if (!Number.isSafeInteger(dailyLimit) || dailyLimit < DEFAULT_REPUTATION_DAILY_LIMIT || dailyLimit > MAX_REPUTATION_DAILY_LIMIT) {
    throw new RangeError("The daily reputation vote limit must be between 3 and 50.");
  }
  const cleanReason = typeof reason === "string" ? reason.trim().replace(/\s+/g, " ") : "";
  if (value < 0 && cleanReason.length < 3) throw new RangeError("Negative reputation needs a short, respectful reason (at least 3 characters).");
  if (cleanReason.length > REPUTATION_REASON_MAX_LENGTH) throw new RangeError("Reputation reasons must be 180 characters or fewer.");

  const { start, end } = getReputationDayWindow(now);
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.reputationCooldown.upsert({
        where: { guildId_giverId: { guildId, giverId } },
        create: { guildId, giverId, lastGivenAt: null },
        update: {}
      });
      // Touch the single per-member row on every attempt. This serializes
      // concurrent vote attempts for the same member without adding schema.
      await tx.reputationCooldown.updateMany({
        where: { guildId, giverId },
        data: { lastGivenAt: now }
      });
      const used = await tx.reputationVote.count({
        where: { guildId, giverId, createdAt: { gte: start, lt: end } }
      });
      if (used >= dailyLimit) {
        return { ok: false, code: "DAILY_LIMIT", used, limit: dailyLimit, retryAt: end };
      }
      const vote = await tx.reputationVote.create({
        data: { guildId, giverId, receiverId, value, reason: cleanReason || null, createdAt: now }
      });
      return { ok: true, vote, used: used + 1, limit: dailyLimit };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error?.code === "P2034" || error?.code === "P2002") {
      return { ok: false, code: "RETRY", retryAt: new Date(now.getTime() + 2000), limit: dailyLimit };
    }
    throw error;
  }
}

export async function getReputationHistory(prisma, guildId, userId, take = 10) {
  return prisma.reputationVote.findMany({
    where: { guildId, receiverId: userId, reversedAt: null },
    orderBy: { createdAt: "desc" },
    take: Math.min(25, Math.max(1, take))
  });
}
