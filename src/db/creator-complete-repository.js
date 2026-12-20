import { encryptCreatorToken, decryptCreatorToken } from "./creator-token-crypto.js";

export async function getCreatorDashboard(prisma, guildId, userId) {
  const [application, videoCount, videosByPlatform, inviteCountRaw, grants, milestones, metrics] = await Promise.all([
    prisma.creatorApplication.findFirst({ where: { guildId, userId, status: "approved" }, orderBy: { reviewedAt: "desc" } }),
    prisma.creatorVideo.count({ where: { guildId, userId } }),
    prisma.creatorVideo.groupBy({ by: ["platform"], where: { guildId, userId }, _count: { _all: true } }),
    prisma.creatorInviteAttribution.count({ where: { guildId, inviterId: userId } }),
    prisma.creatorRewardGrant.findMany({ where: { guildId, userId }, orderBy: { grantedAt: "desc" } }),
    prisma.creatorRewardMilestone.findMany({ where: { guildId }, orderBy: [{ metric: "asc" }, { threshold: "asc" }] }),
    prisma.creatorVideo.aggregate({ where: { guildId, userId }, _sum: { viewCount: true, likeCount: true, commentCount: true, shareCount: true } })
  ]);
  const inviteCount = application?.inviteTrackingOptOut ? 0 : inviteCountRaw;
  const progress = milestones.filter((milestone) => milestone.enabled).map((milestone) => {
    const current = milestone.metric === "videos" ? videoCount : milestone.metric === "invites" ? inviteCount : 0;
    return { key: milestone.key, name: milestone.name, metric: milestone.metric, threshold: milestone.threshold, current, reached: current >= milestone.threshold };
  });
  return {
    approved: Boolean(application), approvedAt: application?.reviewedAt ?? null,
    videoCount, videosByPlatform: Object.fromEntries(videosByPlatform.map((row) => [row.platform, row._count._all])),
    inviteCount, inviteTrackingOptOut: application?.inviteTrackingOptOut ?? false, views: metrics._sum.viewCount ?? 0n, likes: metrics._sum.likeCount ?? 0, comments: metrics._sum.commentCount ?? 0, shares: metrics._sum.shareCount ?? 0,
    rewards: grants.map((grant) => ({ ...grant, milestoneName: milestones.find((milestone) => milestone.id === grant.milestoneId)?.name ?? grant.milestoneId })), milestones: progress
  };
}

export async function getCreatorLeaderboard(prisma, guildId, metric = "videos", limit = 10, since = null) {
  if (!["videos", "invites", "views"].includes(metric)) throw new TypeError("Creator leaderboard metric must be videos, invites or views.");
  const take = Math.max(1, Math.min(25, Number.isInteger(limit) ? limit : 10));
  if (metric === "views") {
    const rows = await prisma.creatorVideo.groupBy({ by: ["userId"], where: { guildId, ...(since ? { createdAt: { gte: since } } : {}) }, _sum: { viewCount: true }, orderBy: [{ _sum: { viewCount: "desc" } }, { userId: "asc" }], take });
    return rows.map((row) => ({ userId: row.userId, score: String(row._sum.viewCount ?? 0n) }));
  }
  let rows;
  if (metric === "videos") {
    rows = await prisma.creatorVideo.groupBy({ by: ["userId"], where: { guildId, ...(since ? { createdAt: { gte: since } } : {}) }, _count: { _all: true }, orderBy: [{ _count: { userId: "desc" } }, { userId: "asc" }], take });
  } else {
    const eligible = await prisma.creatorApplication.findMany({ where: { guildId, status: "approved", inviteTrackingOptOut: false }, select: { userId: true } });
    const creatorIds = eligible.map((row) => row.userId);
    if (!creatorIds.length) return [];
    rows = await prisma.creatorInviteAttribution.groupBy({ by: ["inviterId"], where: { guildId, inviterId: { in: creatorIds }, ...(since ? { joinedAt: { gte: since } } : {}) }, _count: { _all: true }, orderBy: [{ _count: { inviterId: "desc" } }, { inviterId: "asc" }], take });
  }
  return rows.map((row) => ({ userId: metric === "videos" ? row.userId : row.inviterId, score: row._count._all }));
}

export async function recordCreatorInviteAttribution(prisma, { guildId, userId, inviterId, inviteCode = null, joinedAt = new Date() }) {
  if (!guildId || !userId || !inviterId || userId === inviterId) return { created: false, reason: "invalid" };
  try {
    const attribution = await prisma.creatorInviteAttribution.create({ data: { guildId, userId, inviterId, inviteCode, joinedAt } });
    return { created: true, attribution };
  } catch (error) {
    if (error?.code === "P2002") return { created: false, reason: "already_attributed" };
    throw error;
  }
}

export async function listCreatorRewardMilestones(prisma, guildId) {
  return prisma.creatorRewardMilestone.findMany({ where: { guildId }, orderBy: [{ metric: "asc" }, { threshold: "asc" }] });
}

export async function saveCreatorRewardMilestone(prisma, guildId, input) {
  const { key, name, metric, threshold, roleId = null, coins = 0, enabled = true } = input ?? {};
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(key ?? "")) throw new TypeError("Milestone key must be 2–40 lowercase letters, numbers, underscores or hyphens.");
  if (typeof name !== "string" || !name.trim() || name.length > 80) throw new TypeError("Milestone name must be 1–80 characters.");
  if (!["videos", "invites"].includes(metric)) throw new TypeError("Milestone metric must be videos or invites.");
  if (!Number.isSafeInteger(threshold) || threshold < 1 || threshold > 1000000) throw new RangeError("Milestone threshold must be between 1 and 1,000,000.");
  if (roleId !== null && (typeof roleId !== "string" || !/^\d{17,20}$/.test(roleId))) throw new TypeError("Milestone role must be a valid Discord role ID.");
  if (!Number.isSafeInteger(coins) || coins < 0 || coins > 100000) throw new RangeError("Milestone coins must be between 0 and 100,000.");
  if (typeof enabled !== "boolean" || (!roleId && coins === 0)) throw new TypeError("Enable a milestone and configure a role or coin reward.");
  return prisma.creatorRewardMilestone.upsert({
    where: { guildId_key: { guildId, key } },
    create: { guildId, key, name: name.trim(), metric, threshold, roleId, coins, enabled },
    update: { name: name.trim(), metric, threshold, roleId, coins, enabled }
  });
}

export async function grantCreatorMilestone(prisma, { guildId, userId, milestone, metricValue }) {
  if (!milestone?.id || !Number.isSafeInteger(metricValue) || metricValue < milestone.threshold) return { granted: false, reason: "not_reached" };
  try {
    return await prisma.$transaction(async (tx) => {
      const grant = await tx.creatorRewardGrant.create({
        data: { guildId, userId, milestoneId: milestone.id, metricValue, roleId: milestone.roleId, coins: milestone.coins }
      });
      if (milestone.coins > 0) {
        await tx.currencyAccount.upsert({
          where: { guildId_userId: { guildId, userId } },
          create: { guildId, userId, balance: milestone.coins },
          update: { balance: { increment: milestone.coins } }
        });
        await tx.currencyTransaction.create({
          data: { guildId, userId, amount: milestone.coins, currency: "coins", type: "creator_milestone" }
        });
      }
      return { granted: true, grant };
    });
  } catch (error) {
    if (error?.code === "P2002") return { granted: false, reason: "already_granted" };
    throw error;
  }
}

export async function markCreatorRewardRoleGranted(prisma, guildId, grantId) {
  return prisma.creatorRewardGrant.updateMany({ where: { id: grantId, guildId, roleGranted: false, revokedAt: null }, data: { roleGranted: true } });
}

export async function createCreatorOAuthState(prisma, { state, guildId, userId, platform, expiresAt }) {
  if (!["youtube", "tiktok"].includes(platform)) throw new TypeError("Unsupported creator platform.");
  return prisma.creatorOAuthState.create({ data: { state, guildId, userId, platform, expiresAt } });
}

export async function consumeCreatorOAuthState(prisma, state, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    const row = await tx.creatorOAuthState.findUnique({ where: { state } });
    if (!row || row.usedAt || row.expiresAt <= now) return null;
    const updated = await tx.creatorOAuthState.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
    return updated.count ? row : null;
  });
}

export async function saveCreatorPlatformConnection(prisma, input) {
  const { guildId, userId, platform, externalUserId, username, externalPlaylistId = null, accessToken, refreshToken = null, tokenExpiresAt = null, scopes = null } = input;
  if (!["youtube", "tiktok"].includes(platform) || !guildId || !userId || !externalUserId || !username) throw new TypeError("Creator platform connection details are incomplete.");
  return prisma.creatorPlatformConnection.upsert({
    where: { guildId_userId_platform: { guildId, userId, platform } },
    create: {
      guildId, userId, platform, externalUserId, username, externalPlaylistId,
      accessTokenCiphertext: encryptCreatorToken(accessToken),
      refreshTokenCiphertext: refreshToken ? encryptCreatorToken(refreshToken) : null,
      tokenExpiresAt, scopes
    },
    update: {
      externalUserId, username, externalPlaylistId, accessTokenCiphertext: encryptCreatorToken(accessToken),
      refreshTokenCiphertext: refreshToken ? encryptCreatorToken(refreshToken) : null,
      tokenExpiresAt, scopes, enabled: true
    }
  });
}

export async function getCreatorPlatformConnections(prisma, guildId) {
  const rows = await prisma.creatorPlatformConnection.findMany({ where: { guildId, enabled: true } });
  return rows.map((row) => ({
    ...row,
    accessToken: decryptCreatorToken(row.accessTokenCiphertext),
    refreshToken: row.refreshTokenCiphertext ? decryptCreatorToken(row.refreshTokenCiphertext) : null
  }));
}

export async function updateCreatorPlatformPoll(prisma, connectionId, { checkedAt = new Date(), lastExternalVideoId = null, enabled } = {}) {
  return prisma.creatorPlatformConnection.update({
    where: { id: connectionId },
    data: { lastCheckedAt: checkedAt, ...(lastExternalVideoId ? { lastExternalVideoId } : {}), ...(typeof enabled === "boolean" ? { enabled } : {}) }
  });
}

export async function getPendingCreatorRewardRoles(prisma, guildId, userId) {
  return prisma.creatorRewardGrant.findMany({
    where: { guildId, userId, roleGranted: false, roleId: { not: null }, revokedAt: null },
    orderBy: { grantedAt: "asc" }
  });
}

export async function setCreatorInviteTrackingOptOut(prisma, guildId, userId, optOut) {
  if (typeof optOut !== "boolean") throw new TypeError("Invite tracking preference must be true or false.");
  return prisma.$transaction(async (tx) => {
    const application = await tx.creatorApplication.findFirst({ where: { guildId, userId, status: "approved" } });
    if (!application) return { updated: false, reason: "not_approved" };
    await tx.creatorApplication.update({ where: { id: application.id }, data: { inviteTrackingOptOut: optOut } });
    if (optOut) {
      await tx.creatorInviteAttribution.deleteMany({ where: { guildId, inviterId: userId } });
    }
    return { updated: true, inviteTrackingOptOut: optOut };
  });
}

export async function revokeCreatorMilestone(prisma, { guildId, userId, milestoneKey, reviewerId }) {
  return prisma.$transaction(async (tx) => {
    const milestone = await tx.creatorRewardMilestone.findUnique({ where: { guildId_key: { guildId, key: milestoneKey } } });
    if (!milestone) return { revoked: false, reason: "missing_milestone" };
    const grant = await tx.creatorRewardGrant.findUnique({
      where: { guildId_userId_milestoneId: { guildId, userId, milestoneId: milestone.id } }
    });
    if (!grant) return { revoked: false, reason: "missing_grant" };
    if (grant.revokedAt) return { revoked: false, reason: "already_revoked", grant };
    const claimed = await tx.creatorRewardGrant.updateMany({
      where: { id: grant.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedById: reviewerId, roleRevoked: !grant.roleId }
    });
    if (!claimed.count) return { revoked: false, reason: "already_revoked" };
    let coinsReversed = 0;
    if (grant.coins > 0) {
      const account = await tx.currencyAccount.findUnique({ where: { guildId_userId: { guildId, userId } } });
      coinsReversed = Math.min(Math.max(0, account?.balance ?? 0), grant.coins);
      if (coinsReversed > 0) {
        await tx.currencyAccount.update({
          where: { guildId_userId: { guildId, userId } },
          data: { balance: { decrement: coinsReversed } }
        });
        await tx.currencyTransaction.create({
          data: { guildId, userId, amount: -coinsReversed, currency: "coins", type: "creator_milestone_reversal" }
        });
      }
    }
    const updated = await tx.creatorRewardGrant.update({
      where: { id: grant.id },
      data: { coinsReversed }
    });
    return { revoked: true, grant: updated, coinsReversed, coinsNotRecovered: grant.coins - coinsReversed };
  });
}

export async function getPendingCreatorRewardRoleRevocations(prisma, guildId, userId) {
  return prisma.creatorRewardGrant.findMany({
    where: { guildId, userId, revokedAt: { not: null }, roleId: { not: null }, roleRevoked: false },
    orderBy: { revokedAt: "asc" }
  });
}

export async function markCreatorRewardRoleRevoked(prisma, guildId, grantId) {
  return prisma.creatorRewardGrant.updateMany({
    where: { id: grantId, guildId, revokedAt: { not: null }, roleRevoked: false },
    data: { roleRevoked: true }
  });
}
