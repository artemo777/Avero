import { recordCreatorInviteAttribution } from "../db/creator-complete-repository.js";

const inviteSnapshots = new Map();
const guildQueues = new Map();

async function fetchSnapshot(guild) {
  const invites = await guild.invites.fetch();
  return new Map([...invites.values()].map((invite) => [invite.code, {
    uses: Number.isInteger(invite.uses) ? invite.uses : null,
    inviterId: invite.inviter?.id ?? null
  }]));
}

export async function warmCreatorInviteCache(client, logger = console) {
  const results = await Promise.all([...client.guilds.cache.values()].map(async (guild) => {
    try {
      inviteSnapshots.set(guild.id, await fetchSnapshot(guild));
      return true;
    } catch (error) {
      inviteSnapshots.delete(guild.id);
      logger.warn?.("Creator invite attribution unavailable for guild " + guild.id + " (Manage Server invite access required): " + (error?.message ?? error));
      return false;
    }
  }));
  return results.filter(Boolean).length;
}

export function handleCreatorInviteCreate(invite) {
  const guildId = invite?.guild?.id ?? invite?.guildId;
  if (!guildId || !invite?.code) return false;
  const snapshot = inviteSnapshots.get(guildId);
  if (!snapshot) return false;
  snapshot.set(invite.code, {
    uses: Number.isInteger(invite.uses) ? invite.uses : null,
    inviterId: invite.inviter?.id ?? null
  });
  return true;
}

export function handleCreatorInviteDelete(invite) {
  const guildId = invite?.guild?.id ?? invite?.guildId;
  if (!guildId || !invite?.code) return false;
  return inviteSnapshots.get(guildId)?.delete(invite.code) ?? false;
}

export async function handleCreatorMemberJoin(member, prisma, logger = console) {
  if (!member?.guild || member.user?.bot) return { attributed: false, reason: "ignored" };
  const guildId = member.guild.id;
  const prior = guildQueues.get(guildId) ?? Promise.resolve();
  let resolveQueue;
  const queued = new Promise((resolve) => { resolveQueue = resolve; });
  const chain = prior.then(() => queued);
  guildQueues.set(guildId, chain);
  await prior.catch(() => {});
  const previous = inviteSnapshots.get(guildId);
  try {
    let current;
    try {
      current = await fetchSnapshot(member.guild);
    } catch (error) {
      inviteSnapshots.delete(guildId);
      logger.warn?.("Could not inspect invites for creator attribution in " + guildId + ": " + (error?.message ?? error));
      return { attributed: false, reason: "invite_access_unavailable" };
    }
    inviteSnapshots.set(guildId, current);
    if (!previous) return { attributed: false, reason: "cache_not_ready" };
    const increased = [];
    for (const [code, invite] of current) {
      const old = previous.get(code);
      if (old && old.uses !== null && invite.uses !== null && invite.uses > old.uses && invite.inviterId) increased.push({ code, inviterId: invite.inviterId });
    }
    if (increased.length !== 1) return { attributed: false, reason: increased.length ? "ambiguous" : "no_matching_invite" };
    const match = increased[0];
    const approvedCreator = await prisma.creatorApplication.findFirst({
      where: { guildId, userId: match.inviterId, status: "approved" },
      select: { id: true, inviteTrackingOptOut: true }
    });
    if (!approvedCreator) return { attributed: false, reason: "inviter_not_approved_creator" };
    if (approvedCreator.inviteTrackingOptOut) return { attributed: false, reason: "creator_opted_out" };
    const result = await recordCreatorInviteAttribution(prisma, {
      guildId, userId: member.id, inviterId: match.inviterId, inviteCode: match.code, joinedAt: member.joinedAt ?? new Date()
    });
    if (result.created) {
      const latestCreatorState = await prisma.creatorApplication.findFirst({
        where: { guildId, userId: match.inviterId, status: "approved" },
        select: { inviteTrackingOptOut: true }
      });
      if (!latestCreatorState || latestCreatorState.inviteTrackingOptOut) {
        await prisma.creatorInviteAttribution.deleteMany({ where: { guildId, userId: member.id, inviterId: match.inviterId } });
        return { attributed: false, reason: "creator_opted_out" };
      }
    }
    return { attributed: result.created, reason: result.reason ?? "matched", inviterId: match.inviterId };
  } finally {
    resolveQueue();
    if (guildQueues.get(guildId) === chain) guildQueues.delete(guildId);
  }
}
