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
    await withSqliteWriteRetry(() => prisma.$transaction(async (tx) => {
      let settled = 0;
      for (const session of eligible) {
        const last = new Date(session.lastSettledAt).getTime();
        if (!Number.isFinite(last) || last >= now) continue;

        // Advance the session cursor conditionally before adding stats. The
        // transaction makes both changes atomic, and the compare-and-set makes
        // a retry safe even if a commit succeeded but its response timed out.
        const claimed = await tx.activityVoiceSession.updateMany({
          where: { id: session.id, lastSettledAt: session.lastSettledAt },
          data: { lastSettledAt: new Date(now) }
        });
        if (claimed.count !== 1) continue;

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
        settled += 1;
      }
      return settled;
    }, { maxWait: 10000, timeout: 60000 }));
    return eligible.length;
  } finally {
    for (const session of eligible) settlingSessions.delete(session.id);
  }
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

const MESSAGE_BATCH_MAX = 200;
const MESSAGE_BATCH_INTERVAL_MS = 250;
const MESSAGE_QUEUE_MAX = 10000;
const pendingLiveMessages = [];
let liveMessageFlushTimer;
let liveMessageFlushPromise;
let liveMessageQueueWarning = false;

function isTransientSqliteWriteError(error) {
  const code = String(error?.code ?? "");
  const message = String(error?.message ?? "").toLowerCase();
  return ["P1008", "P2024", "P2034", "P2002", "LIVE_BATCH_CONFLICT"].includes(code) ||
    message.includes("database is locked") || message.includes("sqlite_busy") ||
    message.includes("socket timeout") || message.includes("timed out");
}

export async function withSqliteWriteRetry(task, { attempts = 4, baseDelayMs = 50 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      if (!isTransientSqliteWriteError(error) || attempt === attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (2 ** attempt)));
    }
  }
  return undefined;
}

export async function recordLiveMessagesBatch(messages, prisma) {
  const unique = new Map();
  for (const message of messages) {
    if (!message?.guildId || !message.author?.id || message.author.bot || message.webhookId || !message.id) continue;
    if (!unique.has(message.id)) unique.set(message.id, { message, now: Number(message.createdTimestamp) || Date.now() });
  }
  if (!unique.size) return 0;

  const entries = [...unique.values()];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const ids = entries.map(({ message }) => message.id);
        const existing = await tx.activityMessageReceipt.findMany({
          where: { messageId: { in: ids } },
          select: { messageId: true }
        });
        const existingIds = new Set(existing.map((row) => row.messageId));
        const accepted = entries.filter(({ message }) => !existingIds.has(message.id));
        if (!accepted.length) return 0;

        const inserted = await tx.activityMessageReceipt.createMany({
          data: accepted.map(({ message }) => ({
            messageId: message.id, guildId: message.guildId, userId: message.author.id
          }))
        });
        // If another process inserted a receipt after our read, roll back and
        // retry so the next read excludes it before counters are incremented.
        if (inserted.count !== accepted.length) {
          const conflict = new Error("Live activity receipt batch changed concurrently.");
          conflict.code = "LIVE_BATCH_CONFLICT";
          throw conflict;
        }

        const increments = new Map();
        for (const { message, now } of accepted) {
          for (const periodType of Object.keys(PERIODS)) {
            const period = getLivePeriod(now, periodType);
            const key = [message.guildId, message.author.id, periodType, period.key].join(":");
            const current = increments.get(key) ?? {
              guildId: message.guildId, userId: message.author.id,
              periodType, periodKey: period.key, amount: 0
            };
            current.amount += 1;
            increments.set(key, current);
          }
        }
        for (const item of increments.values()) {
          await incrementStat(tx, item.guildId, item.userId, item.periodType, item.periodKey, "messages", item.amount);
        }
        return accepted.length;
      }, { maxWait: 10000, timeout: 30000 });
    } catch (error) {
      if (!isTransientSqliteWriteError(error) || attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * (2 ** attempt)));
    }
  }
  return 0;
}

export async function recordLiveMessage(message, prisma) {
  return (await recordLiveMessagesBatch([message], prisma)) === 1;
}

async function flushLiveMessageQueue(prisma, logger = console) {
  if (liveMessageFlushPromise) return liveMessageFlushPromise;
  liveMessageFlushPromise = (async () => {
    while (pendingLiveMessages.length) {
      const batch = pendingLiveMessages.splice(0, MESSAGE_BATCH_MAX);
      try {
        await recordLiveMessagesBatch(batch, prisma);
      } catch (error) {
        pendingLiveMessages.unshift(...batch);
        logger.error?.("[Live leaderboard] Batched message tracking failed:", error);
        break;
      }
    }
  })().finally(() => {
    liveMessageFlushPromise = undefined;
    if (pendingLiveMessages.length < MESSAGE_QUEUE_MAX / 2) liveMessageQueueWarning = false;
    if (pendingLiveMessages.length && !liveMessageFlushTimer) {
      liveMessageFlushTimer = setTimeout(() => {
        liveMessageFlushTimer = undefined;
        void flushLiveMessageQueue(prisma, logger);
      }, 1000);
      liveMessageFlushTimer.unref?.();
    }
  });
  return liveMessageFlushPromise;
}

function enqueueLiveMessage(message, prisma, logger) {
  if (!message?.guildId || message.author?.bot || message.webhookId) return;
  if (pendingLiveMessages.length >= MESSAGE_QUEUE_MAX) {
    if (!liveMessageQueueWarning) {
      liveMessageQueueWarning = true;
      logger.warn?.("[Live leaderboard] Message batch queue is full; chat leaderboard tracking is temporarily dropping events until the database recovers.");
    }
    return;
  }
  pendingLiveMessages.push(message);
  if (pendingLiveMessages.length >= MESSAGE_BATCH_MAX) {
    void flushLiveMessageQueue(prisma, logger);
  } else if (!liveMessageFlushTimer) {
    liveMessageFlushTimer = setTimeout(() => {
      liveMessageFlushTimer = undefined;
      void flushLiveMessageQueue(prisma, logger);
    }, MESSAGE_BATCH_INTERVAL_MS);
    liveMessageFlushTimer.unref?.();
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
      if (existing) {
        await withSqliteWriteRetry(() => prisma.activityVoiceSession.deleteMany({ where: { id: existing.id } }));
      }
      return;
    }

    await withSqliteWriteRetry(() => prisma.activityVoiceSession.upsert({
      where: { guildId_userId: { guildId, userId } },
      create: { id: guildId + ":" + userId, guildId, userId, channelId: newState.channelId, lastSettledAt: now },
      update: { channelId: newState.channelId, lastSettledAt: now }
    }));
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

export async function recoverLiveVoiceSessions(prisma, guilds, logger = console) {
  // Do not credit time while the process was offline. Rebuild only currently
  // connected eligible members, starting their new session at this boot.
  await withSqliteWriteRetry(() => prisma.activityVoiceSession.deleteMany());
  const now = new Date();
  const recovered = [];
  for (const guild of guilds) {
    for (const state of guild.voiceStates.cache.values()) {
      if (!isEligibleVoiceState(state)) continue;
      recovered.push({
        id: guild.id + ":" + state.id,
        guildId: guild.id,
        userId: state.id,
        channelId: state.channelId,
        lastSettledAt: now
      });
    }
  }

  // Bounded bulk inserts avoid thousands of startup writes competing with
  // other SQLite activity as the bot reconnects.
  for (let index = 0; index < recovered.length; index += 500) {
    const batch = recovered.slice(index, index + 500);
    await withSqliteWriteRetry(() => prisma.activityVoiceSession.createMany({
      data: batch,
      skipDuplicates: true
    }));
  }
  logger.info?.("[Live leaderboard] Recovered active voice sessions:", recovered.length);
  return recovered.length;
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
      await recoverLiveVoiceSessions(prisma, client.guilds.cache.values(), logger);
    } catch (error) {
      logger.error?.("[Live leaderboard] Voice session recovery failed:", error);
    }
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
    await flushLiveMessageQueue(prisma, logger);
    if (pendingLiveMessages.length) {
      logger.warn?.("[Live leaderboard] Some queued chat activity could not be flushed before shutdown.");
    }
    const sessions = await prisma.activityVoiceSession.findMany();
    const now = Date.now();
    for (let index = 0; index < sessions.length; index += 100) {
      await settleVoiceSessionChunk(prisma, sessions.slice(index, index + 100), now);
    }
  };
}

export function registerLiveLeaderboardEvents(client, prisma, logger = console) {
  client.on(Events.MessageCreate, (message) => {
    enqueueLiveMessage(message, prisma, logger);
  });
  client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    void handleLiveVoiceState(oldState, newState, prisma).catch((error) => logger.error?.("[Live leaderboard] Voice tracking failed:", error));
  });

}
