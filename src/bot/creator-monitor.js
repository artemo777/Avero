import {
  getCreatorPlatformConnections, saveCreatorPlatformConnection, updateCreatorPlatformPoll
} from "../db/creator-complete-repository.js";
import { processCreatorMilestoneRewards } from "./creator-rewards.js";

const POLL_INTERVAL_MS = 15 * 60 * 1000;

async function jsonResponse(response, label) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(label + " returned HTTP " + response.status + ".");
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

function safeBigInt(value) {
  if (value === undefined || value === null || !/^\d+$/.test(String(value))) return null;
  try { return BigInt(value); } catch { return null; }
}

function safeCount(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

async function refreshConnection(connection) {
  if (!connection.tokenExpiresAt || connection.tokenExpiresAt.getTime() > Date.now() + 5 * 60 * 1000) return connection;
  if (!connection.refreshToken) throw new Error("Creator connection has no refresh token.");
  let tokens;
  if (connection.platform === "youtube") {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.YOUTUBE_CLIENT_ID ?? "",
        client_secret: process.env.YOUTUBE_CLIENT_SECRET ?? "",
        refresh_token: connection.refreshToken,
        grant_type: "refresh_token"
      })
    });
    tokens = await jsonResponse(response, "YouTube token refresh");
    if (!tokens.access_token) throw new Error("YouTube token refresh returned no access token.");
  } else {
    const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: process.env.TIKTOK_CLIENT_KEY ?? "",
        client_secret: process.env.TIKTOK_CLIENT_SECRET ?? "",
        refresh_token: connection.refreshToken,
        grant_type: "refresh_token"
      })
    });
    const body = await jsonResponse(response, "TikTok token refresh");
    tokens = body.data ?? body;
    if (!tokens.access_token || !tokens.refresh_token) throw new Error("TikTok token refresh returned an incomplete token bundle.");
  }
  await saveCreatorPlatformConnection(connection._prisma, {
    guildId: connection.guildId, userId: connection.userId, platform: connection.platform,
    externalUserId: connection.externalUserId, username: connection.username,
    externalPlaylistId: connection.externalPlaylistId,
    accessToken: tokens.access_token, refreshToken: tokens.refresh_token || connection.refreshToken,
    tokenExpiresAt: new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000),
    scopes: tokens.scope || connection.scopes
  });
  return { ...connection, accessToken: tokens.access_token, refreshToken: tokens.refresh_token || connection.refreshToken, tokenExpiresAt: new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000) };
}

async function listYouTubeUploads(connection) {
  if (!connection.externalPlaylistId) throw new Error("YouTube uploads playlist is missing; reconnect the account.");
  const params = new URLSearchParams({ part: "snippet,contentDetails", playlistId: connection.externalPlaylistId, maxResults: "10" });
  const response = await fetch("https://youtube.googleapis.com/youtube/v3/playlistItems?" + params, {
    headers: { authorization: "Bearer " + connection.accessToken }
  });
  const page = await jsonResponse(response, "YouTube uploads lookup");
  const items = (page.items ?? []).map((item) => ({
    id: item.contentDetails?.videoId,
    title: item.snippet?.title || "New YouTube video",
    description: item.snippet?.description || "",
    url: item.contentDetails?.videoId ? "https://www.youtube.com/watch?v=" + item.contentDetails.videoId : null,
    publishedAt: item.snippet?.publishedAt ? new Date(item.snippet.publishedAt) : null
  })).filter((item) => item.id && item.url);
  if (!items.length) return [];
  const ids = items.map((item) => item.id).join(",");
  const statsResponse = await fetch("https://youtube.googleapis.com/youtube/v3/videos?part=statistics&id=" + encodeURIComponent(ids), {
    headers: { authorization: "Bearer " + connection.accessToken }
  });
  const statsPage = await jsonResponse(statsResponse, "YouTube video statistics lookup");
  const stats = new Map((statsPage.items ?? []).map((item) => [item.id, item.statistics ?? {}]));
  return items.map((item) => {
    const value = stats.get(item.id) ?? {};
    return { ...item, viewCount: safeBigInt(value.viewCount), likeCount: safeCount(value.likeCount), commentCount: safeCount(value.commentCount), shareCount: null };
  });
}

async function listTikTokUploads(connection) {
  const response = await fetch("https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,create_time,share_url,view_count,like_count,comment_count,share_count", {
    method: "POST",
    headers: { authorization: "Bearer " + connection.accessToken, "content-type": "application/json" },
    body: JSON.stringify({ max_count: 20 })
  });
  const body = await jsonResponse(response, "TikTok video list");
  if (body.error && body.error.code !== "ok" && body.error.code !== 0) throw new Error("TikTok video list returned an API error.");
  return (body.data?.videos ?? []).map((item) => ({
    id: item.id,
    title: item.title || item.video_description || "New TikTok video",
    description: item.video_description || "",
    url: item.share_url,
    publishedAt: item.create_time ? new Date(Number(item.create_time) * 1000) : null,
    viewCount: safeBigInt(item.view_count),
    likeCount: safeCount(item.like_count),
    commentCount: safeCount(item.comment_count),
    shareCount: safeCount(item.share_count)
  })).filter((item) => {
    if (!item.id || !item.url) return false;
    try { return ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"].includes(new URL(item.url).hostname); }
    catch { return false; }
  });
}

function extractExternalVideoId(platform, value) {
  try {
    const url = new URL(value);
    if (platform === "youtube") {
      if (url.hostname === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] ?? null;
      const queryId = url.searchParams.get("v");
      if (queryId) return queryId;
      return url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? null;
    }
    return url.pathname.match(/\/video\/(\d+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function updateExistingVideo(prisma, connection, item) {
  let existing = await prisma.creatorVideo.findFirst({
    where: { guildId: connection.guildId, platform: connection.platform, externalVideoId: item.id }
  });
  if (!existing) {
    existing = await prisma.creatorVideo.findFirst({ where: { guildId: connection.guildId, videoUrl: item.url } });
  }
  if (!existing) {
    const manualRows = await prisma.creatorVideo.findMany({
      where: { guildId: connection.guildId, userId: connection.userId, platform: connection.platform, externalVideoId: null },
      select: { id: true, videoUrl: true },
      orderBy: { createdAt: "desc" },
      take: 200
    });
    existing = manualRows.find((row) => extractExternalVideoId(connection.platform, row.videoUrl) === item.id) ?? null;
  }
  if (!existing) return null;
  await prisma.creatorVideo.update({ where: { id: existing.id }, data: {
    externalVideoId: item.id, viewCount: item.viewCount, likeCount: item.likeCount,
    commentCount: item.commentCount, shareCount: item.shareCount, metricsUpdatedAt: new Date()
  } });
  return existing;
}

async function publishNewVideo(client, prisma, guild, connection, settings, item, logger) {
  if (!settings.creatorBoostSettings?.enabled || !settings.creatorBoostSettings?.showcaseChannelId) return false;
  const approved = await prisma.creatorApplication.findFirst({
    where: { guildId: guild.id, userId: connection.userId, status: "approved" },
    select: { id: true }
  });
  if (!approved) return false;
  const channel = await guild.channels.fetch(settings.creatorBoostSettings.showcaseChannelId).catch(() => null);
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const permissions = botMember && channel?.permissionsFor?.(botMember);
  if (!channel?.isTextBased?.() || !permissions?.has(["ViewChannel", "SendMessages", "EmbedLinks"])) {
    logger.warn?.("Creator auto-publish skipped: showcase channel or permissions unavailable in " + guild.id);
    return false;
  }
  const placeholder = "pending:" + connection.platform + ":" + item.id;
  let record;
  try {
    record = await prisma.creatorVideo.create({ data: {
      guildId: guild.id, userId: connection.userId, platform: connection.platform,
      videoUrl: item.url, title: item.title.slice(0, 150), channelId: channel.id,
      messageId: placeholder, externalVideoId: item.id, autoDetected: true,
      viewCount: item.viewCount, likeCount: item.likeCount, commentCount: item.commentCount,
      shareCount: item.shareCount, metricsUpdatedAt: new Date()
    } });
  } catch (error) {
    if (error?.code === "P2002") {
      await updateExistingVideo(prisma, connection, item);
      return false;
    }
    throw error;
  }
  try {
    const { EmbedBuilder } = await import("discord.js");
    const embed = new EmbedBuilder().setColor(connection.platform === "youtube" ? 0xff3333 : 0x111111)
      .setTitle(item.title.slice(0, 256))
      .setDescription("A new video from <@" + connection.userId + "> is live. Check it out and support the creator.")
      .addFields({ name: "Platform", value: connection.platform === "youtube" ? "YouTube" : "TikTok", inline: true },
        { name: "Watch", value: "[Open video](" + item.url + ")" })
      .setFooter({ text: "Avero Creator Boost · automatic upload" })
      .setTimestamp(item.publishedAt ?? new Date());
    const message = await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    await prisma.creatorVideo.update({ where: { id: record.id }, data: { messageId: message.id } });
    await processCreatorMilestoneRewards(guild, prisma, connection.userId);
    return true;
  } catch (error) {
    await prisma.creatorVideo.delete({ where: { id: record.id } }).catch(() => {});
    logger.warn?.("Creator upload could not be published in " + guild.id + ": " + (error?.message ?? error));
    return false;
  }
}

async function pollConnection(client, prisma, guild, connection, logger) {
  const settings = await prisma.guildSettings.findUnique({ where: { guildId: guild.id } });
  if (!settings || settings.creatorBoostSettings?.enabled === false) return;
  let active = connection;
  try {
    active = await refreshConnection({ ...connection, _prisma: prisma });
    const uploads = active.platform === "youtube" ? await listYouTubeUploads(active) : await listTikTokUploads(active);
    const connectedAt = active.connectedAt instanceof Date ? active.connectedAt : new Date(active.connectedAt);
    for (const item of uploads) {
      if (item.publishedAt && item.publishedAt > connectedAt) {
        const updated = await updateExistingVideo(prisma, active, item);
        if (!updated) await publishNewVideo(client, prisma, guild, active, settings, item, logger);
      } else {
        await updateExistingVideo(prisma, active, item);
      }
    }
    await updateCreatorPlatformPoll(prisma, active.id, {
      checkedAt: new Date(),
      lastExternalVideoId: uploads[0]?.id ?? active.lastExternalVideoId
    });
  } catch (error) {
    const errorText = String(error?.payload?.error ?? error?.payload?.error_description ?? error?.message ?? "");
    if (error?.status === 401 || /invalid_grant|access_denied|revoked/i.test(errorText)) {
      await updateCreatorPlatformPoll(prisma, active.id, { checkedAt: new Date(), enabled: false }).catch(() => {});
      logger.warn?.("Creator " + active.platform + " connection was disabled after authorization expired or was revoked for " + guild.id);
      return;
    }
    logger.warn?.("Creator " + active.platform + " polling failed for " + guild.id + ": " + (error?.message ?? error));
  }
}

export function startCreatorUploadMonitoring(client, prisma, logger = console, intervalMs = POLL_INTERVAL_MS) {
  let stopped = false;
  let running = false;
  const poll = async () => {
    if (stopped || running) return;
    running = true;
    try {
      for (const guild of client.guilds.cache.values()) {
        let connections = [];
        try { connections = await getCreatorPlatformConnections(prisma, guild.id); }
        catch (error) { logger.warn?.("Could not load creator connections for " + guild.id + ": " + (error?.message ?? error)); }
        for (const connection of connections) await pollConnection(client, prisma, guild, connection, logger);
      }
    } catch (error) {
      logger.warn?.("Creator upload monitoring cycle failed: " + (error?.message ?? error));
    } finally {
      running = false;
    }
  };
  void poll();
  const timer = setInterval(() => void poll(), intervalMs);
  timer.unref?.();
  return () => { stopped = true; clearInterval(timer); };
}
