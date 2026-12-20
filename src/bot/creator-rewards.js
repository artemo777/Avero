import {
  grantCreatorMilestone, getPendingCreatorRewardRoles, getPendingCreatorRewardRoleRevocations, listCreatorRewardMilestones,
  markCreatorRewardRoleGranted, markCreatorRewardRoleRevoked
} from "../db/creator-complete-repository.js";

export async function processCreatorMilestoneRewards(guild, prisma, userId) {
  if (!guild || !userId) return { grants: 0, rolesApplied: 0 };
  const [videoCount, inviteCount, milestones, guildSettings] = await Promise.all([
    prisma.creatorVideo.count({ where: { guildId: guild.id, userId } }),
    prisma.creatorInviteAttribution.count({ where: { guildId: guild.id, inviterId: userId } }),
    listCreatorRewardMilestones(prisma, guild.id),
    prisma.guildSettings.findUnique({ where: { guildId: guild.id }, select: { currencyEnabled: true } })
  ]);
  let grants = 0;
  for (const milestone of milestones) {
    if (!milestone.enabled || (milestone.coins > 0 && guildSettings?.currencyEnabled === false)) continue;
    const metricValue = milestone.metric === "videos" ? videoCount : milestone.metric === "invites" ? inviteCount : 0;
    if (metricValue < milestone.threshold) continue;
    const result = await grantCreatorMilestone(prisma, { guildId: guild.id, userId, milestone, metricValue });
    if (result.granted) grants++;
  }
  const [pending, revocations] = await Promise.all([
    getPendingCreatorRewardRoles(prisma, guild.id, userId),
    getPendingCreatorRewardRoleRevocations(prisma, guild.id, userId)
  ]);
  let rolesApplied = 0;
  let rolesRevoked = 0;
  if (!pending.length && !revocations.length) return { grants, rolesApplied, rolesRevoked };
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member || !botMember) return { grants, rolesApplied, rolesRevoked };
  for (const grant of revocations) {
    const role = await guild.roles.fetch(grant.roleId).catch(() => null);
    if (!role) {
      await markCreatorRewardRoleRevoked(prisma, guild.id, grant.id);
      rolesRevoked++;
      continue;
    }
    if (role.managed || role.position >= botMember.roles.highest.position) continue;
    try {
      if (member.roles.cache.has(role.id)) await member.roles.remove(role, "Avero Creator Boost reward revoked: " + grant.milestoneId);
      await markCreatorRewardRoleRevoked(prisma, guild.id, grant.id);
      rolesRevoked++;
    } catch {
      // Keep the revocation pending so a later creator event can retry.
    }
  }
  for (const grant of pending) {
    const role = await guild.roles.fetch(grant.roleId).catch(() => null);
    if (!role || role.managed || role.position >= botMember.roles.highest.position) continue;
    try {
      if (!member.roles.cache.has(role.id)) await member.roles.add(role, "Avero Creator Boost milestone: " + grant.milestoneId);
      await markCreatorRewardRoleGranted(prisma, guild.id, grant.id);
      rolesApplied++;
    } catch {
      // Keep the grant pending so a later dashboard or creator event can retry.
    }
  }
  return { grants, rolesApplied, rolesRevoked };
}
