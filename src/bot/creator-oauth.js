import { consumeCreatorOAuthState, saveCreatorPlatformConnection } from "../db/creator-complete-repository.js";
import { assertCreatorTokenEncryptionReady } from "../db/creator-token-crypto.js";

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + " is not configured.");
  return value;
}

export function creatorOAuthRedirectUri() {
  const value = required("CREATOR_OAUTH_REDIRECT_URI");
  const url = new URL(value);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("CREATOR_OAUTH_REDIRECT_URI must use HTTPS.");
  if (url.pathname !== "/creator/oauth/callback") throw new Error("CREATOR_OAUTH_REDIRECT_URI must end with /creator/oauth/callback.");
  return url.toString();
}

export function creatorAuthorizationUrl(platform, state) {
  assertCreatorTokenEncryptionReady();
  const redirectUri = creatorOAuthRedirectUri();
  if (platform === "youtube") {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: required("YOUTUBE_CLIENT_ID"),
      client_secret: required("YOUTUBE_CLIENT_SECRET"),
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "https://www.googleapis.com/auth/youtube.readonly",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state
    });
    return url.toString();
  }
  if (platform === "tiktok") {
    const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
    url.search = new URLSearchParams({
      client_key: required("TIKTOK_CLIENT_KEY"),
      client_secret: required("TIKTOK_CLIENT_SECRET"),
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "user.info.basic,video.list",
      state
    });
    return url.toString();
  }
  throw new TypeError("Unsupported creator platform.");
}

async function readJson(response, label) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(label + " failed with HTTP " + response.status + ".");
  return body;
}

export async function handleCreatorOAuthCallback(url, prisma) {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.has("error")) return { status: 400, message: "The platform authorization was cancelled or denied. You can close this page and try again from Discord." };
  if (!code || !state) return { status: 400, message: "The authorization response was incomplete. Start the connection again from Discord." };
  const savedState = await consumeCreatorOAuthState(prisma, state);
  if (!savedState) return { status: 400, message: "This authorization link expired or was already used. Start a new connection from Discord." };
  const redirectUri = creatorOAuthRedirectUri();
  if (savedState.platform === "youtube") {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: required("YOUTUBE_CLIENT_ID"),
        client_secret: required("YOUTUBE_CLIENT_SECRET"),
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri
      })
    });
    const tokens = await readJson(tokenResponse, "YouTube token exchange");
    if (!tokens.access_token || !tokens.refresh_token) throw new Error("YouTube did not return the refreshable access required for monitoring.");
    const channelResponse = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true", {
      headers: { authorization: "Bearer " + tokens.access_token }
    });
    const channelData = await readJson(channelResponse, "YouTube channel lookup");
    const channel = channelData.items?.[0];
    const uploadsPlaylistId = channel?.contentDetails?.relatedPlaylists?.uploads;
    if (!channel?.id || !uploadsPlaylistId) throw new Error("No YouTube channel with an uploads playlist was returned.");
    await saveCreatorPlatformConnection(prisma, {
      guildId: savedState.guildId, userId: savedState.userId, platform: "youtube",
      externalUserId: channel.id, username: channel.snippet?.title || channel.id,
      externalPlaylistId: uploadsPlaylistId,
      accessToken: tokens.access_token, refreshToken: tokens.refresh_token,
      tokenExpiresAt: new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000),
      scopes: tokens.scope || "https://www.googleapis.com/auth/youtube.readonly"
    });
  } else if (savedState.platform === "tiktok") {
    const tokenResponse = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: required("TIKTOK_CLIENT_KEY"),
        client_secret: required("TIKTOK_CLIENT_SECRET"),
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri
      })
    });
    const tokenBody = await readJson(tokenResponse, "TikTok token exchange");
    const tokens = tokenBody.data ?? tokenBody;
    if (!tokens.access_token || !tokens.refresh_token || !tokens.open_id) throw new Error("TikTok did not return a refreshable user authorization.");
    const userResponse = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", {
      headers: { authorization: "Bearer " + tokens.access_token }
    });
    const userBody = await readJson(userResponse, "TikTok profile lookup");
    const user = userBody.data?.user;
    if (!user?.open_id) throw new Error("TikTok did not return the connected profile.");
    await saveCreatorPlatformConnection(prisma, {
      guildId: savedState.guildId, userId: savedState.userId, platform: "tiktok",
      externalUserId: user.open_id, username: user.display_name || user.open_id,
      accessToken: tokens.access_token, refreshToken: tokens.refresh_token,
      tokenExpiresAt: new Date(Date.now() + Number(tokens.expires_in || 7200) * 1000),
      scopes: tokens.scope || "user.info.basic,video.list"
    });
  } else {
    return { status: 400, message: "Unsupported platform connection." };
  }
  return { status: 200, message: "Your creator account is connected. You can return to Discord; Avero will check for new public uploads automatically." };
}

export async function revokeCreatorPlatformConnection(prisma, guildId, userId, platform) {
  const row = await prisma.creatorPlatformConnection.findUnique({
    where: { guildId_userId_platform: { guildId, userId, platform } }
  });
  if (!row) return null;
  let accessToken;
  try {
    const { decryptCreatorToken } = await import("../db/creator-token-crypto.js");
    accessToken = decryptCreatorToken(row.accessTokenCiphertext);
  } catch {
    await prisma.creatorPlatformConnection.delete({ where: { id: row.id } });
    return { removed: true, revoked: false };
  }
  let revoked = false;
  try {
    let response;
    if (platform === "youtube") {
      response = await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: accessToken })
      });
    } else if (platform === "tiktok") {
      response = await fetch("https://open.tiktokapis.com/v2/oauth/revoke/", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_key: required("TIKTOK_CLIENT_KEY"),
          client_secret: required("TIKTOK_CLIENT_SECRET"),
          token: accessToken
        })
      });
    }
    revoked = Boolean(response?.ok);
  } catch {
    revoked = false;
  }
  await prisma.creatorPlatformConnection.delete({ where: { id: row.id } });
  return { removed: true, revoked };
}
