import {
  ContainerBuilder, Events, MessageFlags, SectionBuilder, SeparatorBuilder,
  SeparatorSpacingSize, TextDisplayBuilder, ThumbnailBuilder
} from "discord.js";
import { THEME, discordTimestamp, heading, subtext } from "../../averoui/index.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const REFRESH_MS = 5 * 60 * 1000;
const PERIODS = Object.freeze({ daily: DAY_MS, weekly: WEEK_MS });
const settlingSessions = new Set();
const voiceQueues = new Map();

function serializeVoiceTask(key, task) {
  const previous = voiceQueues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  voiceQueues.set(key, next);
  void next.finally(() => {
    if (voiceQueues.get(key) === next) voiceQueues.delete(key);
  }).catch(() => {});
  return next;
}

export function getLivePeriod(now = Date.now(), periodType = "daily") {
  const duration = PERIODS[periodType];
  if (!duration) throw new TypeError("Unknown live leaderboard period.");
  // Daily periods roll at 00:00 UTC; weekly periods roll at Monday 00:00 UTC.
  const weeklyAnchor = 4 * DAY_MS; // 1970-01-05 was the first Monday after the Unix epoch.
  const start = periodType === "weekly"
    ? Math.floor((now - weeklyAnchor) / duration) * duration + weeklyAnchor
    : Math.floor(now / duration) * duration;
  return { key: String(start), start: new Date(start), end: new Date(start + duration), remainingMs: start + duration - now };
}

function isEligibleVoiceState(state) {
  const channel = state.channel;
  return Boolean(channel && !state.member?.user?.bot && channel.isVoiceBased?.());
}

async function ensureSetting(prisma, guildId) {
  return prisma.activityBoardSetting.upsert({
    where: { guildId },
    create: { guildId },
    update: {}
  });
}

async function incrementStat(prisma, guildId, userId, periodType, periodKey, field, amount) {
  if (amount <= 0) return;
  await prisma.activityStat.upsert({
    where: { guildId_userId_periodType_periodKey: { guildId, userId, periodType, periodKey } },
    create: { id: guildId + ":" + userId + ":" + periodType + ":" + periodKey, guildId, userId, periodType, periodKey, [field]: amount },
    update: { [field]: { increment: amount } }
  });
}

async function addActivity(prisma, guildId, userId, field, amount, now = Date.now()) {
  for (const periodType of Object.keys(PERIODS)) {
    const period = getLivePeriod(now, periodType);
    await incrementStat(prisma, guildId, userId, periodType, period.key, field, amount);
  }
}

async function serializeVoiceTasks(keys, task) {
  const uniqueKeys = [...new Set(keys)];
  const previous = uniqueKeys.map((key) => voiceQueues.get(key) ?? Promise.resolve());
  const next = Promise.all(previous.map((entry) => entry.catch(() => {}))).then(task);
  for (const key of uniqueKeys) voiceQueues.set(key, next);
  try {
    return await next;
  } finally {
    for (const key of uniqueKeys) {
      if (voiceQueues.get(key) === next) voiceQueues.delete(key);
    }
  }
}

export async function settleVoiceSessionsBatch(prisma, sessions, now = Date.now()) {
  const eligible = sessions.filter((session) => !settlingSessions.has(session.id));
  if (!eligible.length) return 0;
  for (const session of eligible) settlingSessions.add(session.id);
  try {
    await prisma.$transaction(async (tx) => {
      for (const session of eligible) {
        const last = new Date(session.lastSettledAt).getTime();
        if (!Number.isFinite(last) || last >= now) continue;
        // Split each session at UTC period boundaries before aggregating writes.
        let cursor = last;
        while (cursor < now) {
          const day = getLivePeriod(cursor, "daily");
          const week = getLivePeriod(cursor, "weekly");
          const boundary = Math.min(day.end.getTime(), week.end.getTime(), now);
          const seconds = Math.max(0, Math.floor((boundary - cursor) / 1000));
          if (seconds) {
            await incrementStat(tx, session.guildId, session.userId, "daily", day.key, "voiceSeconds", seconds);
            await incrementStat(tx, session.guildId, session.userId, "weekly", week.key, "voiceSeconds", seconds);
          }
          cursor = boundary;
        }
        await tx.activityVoiceSession.update({
          where: { id: session.id },
          data: { lastSettledAt: new Date(now) }
        });
      }
    }, { maxWait: 10000, timeout: 60000 });
    return eligible.length;
  } finally {
    for (const session of eligible) settlingSessions.delete(session.id);
  }
}

async function settleVoiceSession(prisma, session, now = Date.now()) {
  const key = session.guildId + ":" + session.userId;
  return serializeVoiceTasks([key], async () => {
    const current = await prisma.activityVoiceSession.findUnique({
      where: { guildId_userId: { guildId: session.guildId, userId: session.userId } }
    });
    if (current) await settleVoiceSessionsBatch(prisma, [current], now);
  });
}

async function settleVoiceSessionChunk(prisma, sessions, now = Date.now()) {
  const keys = sessions.map((session) => session.guildId + ":" + session.userId);
  return serializeVoiceTasks(keys, async () => {
    const current = [];
    for (const session of sessions) {
      const row = await prisma.activityVoiceSession.findUnique({
        where: { guildId_userId: { guildId: session.guildId, userId: session.userId } }
      });
      if (row) current.push(row);
    }
    return settleVoiceSessionsBatch(prisma, current, now);
  });
}

export async function recordLiveMessage(message, prisma) {
  if (!message.guildId || message.author?.bot || message.webhookId) return false;
  try {
    const now = Date.now();
    const operations = [
      prisma.activityMessageReceipt.create({
        data: { messageId: message.id, guildId: message.guildId, userId: message.author.id }
      })
    ];
    for (const periodType of Object.keys(PERIODS)) {
      const period = getLivePeriod(now, periodType);
      operations.push(prisma.activityStat.upsert({
        where: { guildId_userId_periodType_periodKey: {
          guildId: message.guildId, userId: message.author.id, periodType, periodKey: period.key
        } },
        create: {
          id: message.guildId + ":" + message.author.id + ":" + periodType + ":" + period.key,
          guildId: message.guildId, userId: message.author.id, periodType, periodKey: period.key,
          messages: 1
        },
        update: { messages: { increment: 1 } }
      }));
    }
    // Array transactions avoid the interactive transaction's 5s callback
    // timeout while keeping receipt deduplication and both period counters atomic.
    await prisma.$transaction(operations);
    return true;
  } catch (error) {
    if (error?.code === "P2002") return false;
    throw error;
  }
}

export async function handleLiveVoiceState(oldState, newState, prisma) {
  const guildId = newState.guild?.id || oldState.guild?.id;
  const userId = newState.id || oldState.id;
  if (!guildId || !userId) return;

  return serializeVoiceTask(guildId + ":" + userId, async () => {
    const existing = await prisma.activityVoiceSession.findUnique({
      where: { guildId_userId: { guildId, userId } }
    });
    const nextEligible = isEligibleVoiceState(newState);
    const now = new Date();

    if (existing) await settleVoiceSessionsBatch(prisma, [existing], now.getTime());

    if (!nextEligible) {
      if (existing) await prisma.activityVoiceSession.delete({ where: { id: existing.id } });
      return;
    }

    if (existing) {
      await prisma.activityVoiceSession.update({
        where: { id: existing.id },
        data: { channelId: newState.channelId, lastSettledAt: now }
      });
    } else {
      await prisma.activityVoiceSession.create({
        data: { id: guildId + ":" + userId, guildId, userId, channelId: newState.channelId, lastSettledAt: now }
      });
    }
  });
}

function displayDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h ? h + "h " + m + "m" : m + "m";
}

async function renderBoard(client, prisma, guildId, periodType, marker) {
  const period = getLivePeriod(Date.now(), periodType);
  const [voiceRows, chatRows] = await Promise.all(["voice", "chat"].map((metric) => prisma.activityStat.findMany({
    where: { guildId, periodType, periodKey: period.key, ...(metric === "voice" ? { voiceSeconds: { gt: 0 } } : { messages: { gt: 0 } }) },
    orderBy: metric === "voice" ? [{ voiceSeconds: "desc" }, { userId: "asc" }] : [{ messages: "desc" }, { userId: "asc" }],
    take: 10
  })));
  const title = (periodType === "daily" ? "Daily" : "Weekly") + " Activity Leaderboard";
  const resetRelative = discordTimestamp(period.end, "R");
  const resetAbsolute = discordTimestamp(period.end, "f");
  const formatRows = (rows, metric) => rows.length
    ? rows.map((row, index) => {
      const value = metric === "voice" ? displayDuration(row.voiceSeconds) : row.messages.toLocaleString("en-US") + " messages";
      return "**" + String(index + 1).padStart(2, "0") + ".**  <@" + row.userId + ">  —  **" + value + "**";
    }).join("\n")
    : "No activity recorded yet.";

  const container = new ContainerBuilder().setAccentColor(THEME.colors.primary);
  const header = new SectionBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(heading(title, 2) + "\n" + subtext("AVERO LIVE ACTIVITY · " + (periodType === "daily" ? "24-HOUR" : "7-DAY") + " RANKINGS"))
  );
  const avatarUrl = client.user?.displayAvatarURL({ size: 128 });
  if (typeof avatarUrl === "string" && /^https:\/\/.+/i.test(avatarUrl)) header.setThumbnailAccessory(new ThumbnailBuilder().setURL(avatarUrl));
  container.addSectionComponents(header);
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent("### 🎙️ Voice activity\n" + formatRows(voiceRows, "voice") + "\n\n### 💬 Chat activity\n" + formatRows(chatRows, "chat")));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(subtext("RESETS " + resetRelative + " · " + resetAbsolute + " · TOP 10 PER CATEGORY · REFRESHES EVERY 5 MINUTES") + "\n" + subtext(marker)));
  return { flags: MessageFlags.IsComponentsV2, components: [container], allowedMentions: { parse: [] } };
}

function componentContainsMarker(component, marker) {
  if (typeof component?.content === "string" && component.content.includes(marker)) return true;
  return Array.isArray(component?.components) &&
    component.components.some((child) => componentContainsMarker(child, marker));
}


async function deliverPeriodRewards(client, prisma, setting, periodType, metric) {
  const period = getLivePeriod(Date.now(), periodType);
  const completedKey = String(period.start.getTime() - PERIODS[periodType]);
  const rules = Array.isArray(setting.rewardRules) ? setting.rewardRules : [];
  const matching = rules.filter((rule) => rule.enabled !== false && rule.periodType === periodType && rule.metric === metric);
  if (!matching.length) return;
  const rows = await prisma.activityStat.findMany({
    where: { guildId: setting.guildId, periodType, periodKey: completedKey,
      ...(metric === "voice" ? { voiceSeconds: { gt: 0 } } : { messages: { gt: 0 } }) },
    orderBy: metric === "voice"
      ? [{ voiceSeconds: "desc" }, { userId: "asc" }]
      : [{ messages: "desc" }, { userId: "asc" }],
    take: 10
  });
  const guild = client.guilds.cache.get(setting.guildId) || await client.guilds.fetch(setting.guildId).catch(() => null);
  for (const rule of matching) {
    const winner = rows[rule.position - 1];
    if (!winner) continue;
    const claimId = [setting.guildId, periodType, completedKey, metric, rule.position].join(":");
    let claim = await prisma.activityRewardClaim.findUnique({
      where: { guildId_periodType_periodKey_metric_position: {
        guildId: setting.guildId, periodType, periodKey: completedKey, metric, position: rule.position
      } }
    });
    if (!claim) {
      try {
        claim = await prisma.activityRewardClaim.create({ data: {
          id: claimId, guildId: setting.guildId, periodType, periodKey: completedKey,
          metric, position: rule.position, userId: winner.userId, roleId: rule.roleId || null,
          coins: rule.coins || 0, gems: rule.gems || 0, itemId: rule.itemId || null,
          currencyGranted: !(rule.coins || rule.gems), roleGranted: !rule.roleId,
          itemGranted: !rule.itemId
        } });
      } catch (error) {
        if (error?.code !== "P2002") throw error;
        claim = await prisma.activityRewardClaim.findUnique({ where: { guildId_periodType_periodKey_metric_position: {
          guildId: setting.guildId, periodType, periodKey: completedKey, metric, position: rule.position
        } } });
      }
    }
    if (!claim || claim.userId !== winner.userId) continue;
    if (!claim.currencyGranted) {
      await prisma.$transaction(async (tx) => {
        // Claim the currency grant with a conditional write. If two refresh
        // workers overlap, only the transaction that flips false -> true pays.
        const reserved = await tx.activityRewardClaim.updateMany({
          where: { id: claim.id, currencyGranted: false },
          data: { currencyGranted: true }
        });
        if (reserved.count !== 1) return;
        await tx.currencyAccount.upsert({
          where: { guildId_userId: { guildId: setting.guildId, userId: claim.userId } },
          create: { guildId: setting.guildId, userId: claim.userId, balance: claim.coins, gemBalance: claim.gems },
          update: { balance: { increment: claim.coins }, gemBalance: { increment: claim.gems } }
        });
      });
      claim.currencyGranted = true;
    }
    if (claim.itemId && !claim.itemGranted) {
      await prisma.$transaction(async (tx) => {
        const reserved = await tx.activityRewardClaim.updateMany({
          where: { id: claim.id, itemGranted: false },
          data: { itemGranted: true }
        });
        if (reserved.count !== 1) return;
        await tx.currencyPurchase.upsert({
          where: { guildId_userId_itemId: { guildId: setting.guildId, userId: claim.userId, itemId: claim.itemId } },
          create: { guildId: setting.guildId, userId: claim.userId, itemId: claim.itemId },
          update: {}
        });
      });
      claim.itemGranted = true;
    }
    if (!claim.roleGranted) {
      const member = guild ? await guild.members.fetch(claim.userId).catch(() => null) : null;
      const role = guild && claim.roleId ? await guild.roles.fetch(claim.roleId).catch(() => null) : null;
      if (member && role && !role.managed && role.id !== guild.id) {
        await member.roles.add(role, "Avero live leaderboard placement reward");
        await prisma.activityRewardClaim.update({ where: { id: claim.id }, data: { roleGranted: true } });
      }
    }
  }
}

async function refreshOneBoard(client, prisma, setting, periodType) {
  const key = periodType;
  const channelId = setting[key + "ChannelId"];
  if (!channelId) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.() || !channel.messages) return;

  const marker = "avero-live-board:" + setting.guildId + ":" + key;
  const payload = await renderBoard(client, prisma, setting.guildId, periodType, marker);
  const messageField = key + "MessageId";
  let boardMessage = setting[messageField]
    ? await channel.messages.fetch(setting[messageField]).catch(() => null)
    : null;

  // Recover a post created just before a process crash but not yet persisted,
  // and remove any duplicate copies of this board's stable marker.
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  const matches = recent
    ? [...recent.values()].filter((message) =>
      message.author?.id === client.user?.id && message.components?.some((component) => componentContainsMarker(component, marker))
    )
    : [];
  if (!boardMessage) boardMessage = matches.shift() ?? null;
  for (const duplicate of matches) {
    if (duplicate.id !== boardMessage?.id) await duplicate.delete().catch(() => {});
  }

  if (boardMessage) {
    if (setting[messageField] !== boardMessage.id) {
      await prisma.activityBoardSetting.update({
        where: { guildId: setting.guildId },
        data: { [messageField]: boardMessage.id }
      });
    }
    await boardMessage.edit(payload);
    return;
  }

  boardMessage = await channel.send(payload);
  try {
    await prisma.activityBoardSetting.update({
      where: { guildId: setting.guildId },
      data: { [messageField]: boardMessage.id }
    });
  } catch (error) {
    await boardMessage.delete().catch(() => {});
    throw error;
  }
}

export async function startLiveLeaderboards(client, prisma, logger = console) {
  let stopped = false;
  let running = false;
  const refresh = async () => {
    if (stopped || running) return;
    running = true;
    try {
      const sessions = await prisma.activityVoiceSession.findMany();
      const now = Date.now();
      // Batch active voice sessions to avoid one SQLite write transaction per
      // member every refresh cycle. Chunks bound transaction size and lock time.
      for (let index = 0; index < sessions.length; index += 100) {
        await settleVoiceSessionChunk(prisma, sessions.slice(index, index + 100), now);
      }
      const settings = await prisma.activityBoardSetting.findMany();
      for (const setting of settings) {
        for (const periodType of ["daily", "weekly"]) {
          try {
            for (const metric of ["voice", "chat"]) await deliverPeriodRewards(client, prisma, setting, periodType, metric);
            await refreshOneBoard(client, prisma, setting, periodType);
          } catch (error) {
            logger.error?.("[Live leaderboard] Board refresh failed:", error);
          }
        }
      }
    } catch (error) {
      logger.error?.("[Live leaderboard] Refresh cycle failed:", error);
    } finally {
      running = false;
    }
  };
  const recoverSessions = async () => {
    try {
      // Do not credit time while the process was offline. Rebuild only currently
      // connected eligible members, starting their new session at this boot.
      await prisma.activityVoiceSession.deleteMany();
      const now = new Date();
      for (const guild of client.guilds.cache.values()) {
        for (const state of guild.voiceStates.cache.values()) {
          if (!isEligibleVoiceState(state)) continue;
          await prisma.activityVoiceSession.create({
            data: { id: guild.id + ":" + state.id, guildId: guild.id, userId: state.id, channelId: state.channelId, lastSettledAt: now }
          });
        }
      }
    } catch (error) { logger.error?.("[Live leaderboard] Voice session recovery failed:", error); }
  };
  // Complete recovery before registering live events so a late startup cleanup
  // cannot erase a newly-created session.
  await recoverSessions();
  await refresh();
  const timer = setInterval(() => void refresh(), REFRESH_MS);
  timer.unref?.();
  return async () => {
    stopped = true;
    clearInterval(timer);
    const sessions = await prisma.activityVoiceSession.findMany();
    const now = Date.now();
    for (let index = 0; index < sessions.length; index += 100) {
      await settleVoiceSessionChunk(prisma, sessions.slice(index, index + 100), now);
    }
  };
}

export function registerLiveLeaderboardEvents(client, prisma, logger = console) {
  client.on(Events.MessageCreate, (message) => {
    void recordLiveMessage(message, prisma).catch((error) => logger.error?.("[Live leaderboard] Message tracking failed:", error));
  });
  client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    void handleLiveVoiceState(oldState, newState, prisma).catch((error) => logger.error?.("[Live leaderboard] Voice tracking failed:", error));
  });

}
