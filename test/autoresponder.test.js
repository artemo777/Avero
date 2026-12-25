import assert from "node:assert/strict";
import test from "node:test";
import { matchesAutoResponseRule, normalizeTriggerText, renderAutoResponseTemplate } from "../src/bot/autoresponder/engine.js";
import { uploadedAttachment, validatePanelRule } from "../src/bot/autoresponder/panel.js";
import { decodeAutoResponseContent, encodeAutoResponseContent, MAX_AUTORESPONSE_MEDIA_BYTES, validateAutoResponseUploadMetadata } from "../src/bot/autoresponder/media.js";
const rule = (overrides = {}) => ({ matchType: "contains", trigger: "hello", caseSensitive: false, ...overrides });
const message = (content, extra = {}) => ({ content, attachments: { size: 0 }, mentions: { users: { size: 0, has: () => false } }, ...extra });
test("normalizes Unicode and case-insensitive text", () => {
  assert.equal(normalizeTriggerText("  HELLO  "), "hello");
  assert.equal(normalizeTriggerText("ＡＢＣ"), "abc");
  assert.equal(normalizeTriggerText("Hello", true), "Hello");
});
test("supports exact, contains, starts-with and ends-with matching", () => {
  assert.equal(matchesAutoResponseRule(rule({ matchType: "exact" }), message("HELLO")), true);
  assert.equal(matchesAutoResponseRule(rule(), message("say hello there")), true);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "starts_with" }), message("hello there")), true);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "ends_with" }), message("say hello")), true);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "exact" }), message("hello there")), false);
});
test("case-sensitive matching respects capitalization", () => {
  assert.equal(matchesAutoResponseRule(rule({ caseSensitive: true }), message("HELLO")), false);
  assert.equal(matchesAutoResponseRule(rule({ caseSensitive: true }), message("hello")), true);
});
test("supports attachment and targeted mention triggers", () => {
  assert.equal(matchesAutoResponseRule(rule({ matchType: "attachment" }), message("", { attachments: { size: 1 } })), true);
  const targetId = "12345678901234567";
  const mentions = { users: { size: 1, has: (id) => id === targetId } };
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: targetId }), message("<@" + targetId + ">", { mentions })), true);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: targetId }), message("", { mentions })), false);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: "22345678901234567" }), message("<@" + targetId + ">", { mentions })), false);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: "" }), message("", { mentions })), false);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "bot_mention" }), message("hello <@bot>", { mentions: { users: { size: 1, has: (id) => id === "bot" } } }), "bot"), true);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "bot_mention" }), message("", { mentions: { users: { size: 1, has: (id) => id === "bot" } } }), "bot"), false);
});
test("member-message trigger only matches the selected author", () => {
  const author = { id: "11111111111111111" };
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_message", trigger: author.id }), message("anything", { author })), true);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_message", trigger: "22222222222222222" }), message("anything", { author })), false);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_message", trigger: "" }), message("anything")), false);
});
test("does not match empty text triggers", () => {
  assert.equal(matchesAutoResponseRule(rule({ trigger: "" }), message("anything")), false);
});
test("renders supported placeholders without interpreting unknown tokens", () => {
  const msg = {
    author: { id: "123", username: "Ada", toString: () => "<@123>" }, guildId: "456",
    guild: { name: "Avero", memberCount: 12 }, channel: { name: "general" }, client: { user: { username: "AveroBot" } }
  };
  assert.equal(renderAutoResponseTemplate("Hi {user} ({username}) in {server}/#{channel}: {member_count}", msg), "Hi <@123> (Ada) in Avero/#general: 12");
  assert.equal(renderAutoResponseTemplate("{unknown}", msg), "{unknown}");
});

function fullRule(overrides = {}) {
  return {
    id: "rule-1", guildId: "30000000000000001", name: "hello", matchType: "contains",
    trigger: "hello", responseType: "text", responseContent: "Hi {username}!",
    randomResponses: [], enabled: true, caseSensitive: false, priority: 0, stopOnMatch: true,
    cooldownSeconds: 0, perUserCooldownSeconds: 0, deleteAfterSeconds: 0,
    allowedChannelIds: [], ignoredChannelIds: [], allowedRoleIds: [], ignoredRoleIds: [],
    ...overrides
  };
}
let runtimeGuildCounter = 81000000000000000n;
function runtimeMessage(overrides = {}) {
  const sent = [];
  runtimeGuildCounter += 1n;
  const message = {
    guildId: String(runtimeGuildCounter), channelId: "40000000000000001",
    guild: { name: "Test", memberCount: 5, members: { me: {} } },
    author: { id: "50000000000000001", username: "Ada", bot: false, toString: () => "<@50000000000000001>" },
    member: { roles: { cache: new Set(["60000000000000001"]) } },
    channel: { name: "general", send: async (payload) => { sent.push(payload); return { delete: async () => {} }; }, permissionsFor: () => ({ has: () => true }) },
    client: { user: { id: "70000000000000001", username: "Avero" } },
    mentions: { users: { size: 0, has: () => false } },
    attachments: { size: 0 }, content: "hello",
    ...overrides
  };
  return { message, sent };
}
function runtimePrisma(rules, cooldownRows = []) {
  const logs = [];
  return {
    logs,
    autoResponseRule: { findMany: async () => rules },
    autoResponseLog: { create: async ({ data }) => { logs.push(data); return data; } },
    $transaction: async (callback) => callback({
      autoResponseCooldown: {
        findMany: async () => cooldownRows,
        upsert: async () => ({})
      }
    })
  };
}
test("message handler sends a templated response and records success", async () => {
  const { handleAutoResponseMessage } = await import("../src/bot/autoresponder/engine.js");
  const { message, sent } = runtimeMessage();
  const prisma = runtimePrisma([fullRule()]);
  assert.equal(await handleAutoResponseMessage(message, prisma), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].content, "Hi Ada!");
  assert.deepEqual(sent[0].allowedMentions, { parse: [], users: [message.author.id], roles: [], repliedUser: false });
  assert.equal(prisma.logs[0].status, "sent");
});
test("message handler enforces channel and role restrictions", async () => {
  const { handleAutoResponseMessage } = await import("../src/bot/autoresponder/engine.js");
  const channelCase = runtimeMessage();
  const channelPrisma = runtimePrisma([fullRule({ allowedChannelIds: ["40000000000000002"] })]);
  assert.equal(await handleAutoResponseMessage(channelCase.message, channelPrisma), 0);
  assert.equal(channelCase.sent.length, 0);
  const roleCase = runtimeMessage();
  const rolePrisma = runtimePrisma([fullRule({ allowedRoleIds: ["60000000000000002"] })]);
  assert.equal(await handleAutoResponseMessage(roleCase.message, rolePrisma), 0);
  assert.equal(roleCase.sent.length, 0);
});
test("channel filters inherit forum parent selections for thread messages", async () => {
  const { handleAutoResponseMessage } = await import("../src/bot/autoresponder/engine.js");
  const forumId = "40000000000000002";
  const allowed = runtimeMessage({ channel: {
    name: "forum-post",
    parentId: forumId,
    send: async (payload) => { allowedSent.push(payload); return { delete: async () => {} }; },
    permissionsFor: () => ({ has: () => true })
  } });
  const allowedSent = [];
  const allowedPrisma = runtimePrisma([fullRule({ allowedChannelIds: [forumId] })]);
  assert.equal(await handleAutoResponseMessage(allowed.message, allowedPrisma), 1);

  const ignoredSent = [];
  const ignored = runtimeMessage({ channel: {
    name: "forum-post",
    parentId: forumId,
    send: async (payload) => { ignoredSent.push(payload); return { delete: async () => {} }; },
    permissionsFor: () => ({ has: () => true })
  } });
  const ignoredPrisma = runtimePrisma([fullRule({ ignoredChannelIds: [forumId] })]);
  assert.equal(await handleAutoResponseMessage(ignored.message, ignoredPrisma), 0);
  assert.equal(ignoredSent.length, 0);
});

test("message handler skips bots and respects active cooldown rows", async () => {
  const { handleAutoResponseMessage } = await import("../src/bot/autoresponder/engine.js");
  const botCase = runtimeMessage({ author: { id: "50000000000000001", username: "Bot", bot: true, toString: () => "<@50000000000000001>" } });
  assert.equal(await handleAutoResponseMessage(botCase.message, runtimePrisma([fullRule()])), 0);
  assert.equal(botCase.sent.length, 0);
  const cooldownCase = runtimeMessage();
  const prisma = runtimePrisma([fullRule({ cooldownSeconds: 60 })], [
    { scopeKey: "__global__", lastTriggeredAt: new Date() }
  ]);
  assert.equal(await handleAutoResponseMessage(cooldownCase.message, prisma), 0);
  assert.equal(cooldownCase.sent.length, 0);
});

test("autoresponder validation explains when a trigger value is required", () => {
  const base = { name: "Welcome", responseContent: "Hello!", matchType: "contains", responseType: "text", trigger: "" };
  assert.throws(() => validatePanelRule(base), /needs a Trigger value/i);
  assert.equal(validatePanelRule({ ...base, matchType: "attachment" }).trigger, "");
  assert.equal(validatePanelRule({ ...base, matchType: "user_mention" }).matchType, "user_mention");
  assert.equal(validatePanelRule({ ...base, matchType: "user_message" }).matchType, "user_message");
  assert.equal(validatePanelRule({ ...base, matchType: "bot_mention" }).matchType, "bot_mention");
});

test("autoresponder allows an attachment-only response without requiring text", () => {
  const base = { name: "Image trigger", responseContent: "", matchType: "attachment", responseType: "text", trigger: "" };
  assert.throws(() => validatePanelRule(base), /Add response text or attach/i);
  assert.equal(validatePanelRule({ ...base, mediaAttached: true }).responseContent, "");
  assert.equal(validatePanelRule({ ...base, responseContent: "Optional caption", mediaAttached: true }).responseContent, "Optional caption");
});

test("autoresponder supports mention as a response format", () => {
  const rule = { name: "Mention", responseContent: "", matchType: "contains", responseType: "mention", trigger: "ping", mediaAttached: true };
  assert.equal(validatePanelRule(rule).responseType, "mention");
});

test("random autoresponder requires at least two non-empty choices", () => {
  const base = { name: "Random", responseContent: "one", matchType: "attachment", responseType: "random", trigger: "" };
  assert.throws(() => validatePanelRule(base), /at least two choices/i);
  assert.equal(validatePanelRule({ ...base, responseContent: "one || two" }).responseContent, "one || two");
});


test("autoresponder media metadata round-trips without changing the response text", () => {
  const media = { filename: "12345678-1234-1234-1234-123456789012.gif", mimeType: "image/gif" };
  const encoded = encodeAutoResponseContent("Welcome **{username}**!", media);
  assert.deepEqual(decodeAutoResponseContent(encoded), {
    content: "Welcome **{username}**!",
    media
  });
});

test("autoresponder upload validation enforces the 8 MB limit and supported media types", () => {
  assert.equal(MAX_AUTORESPONSE_MEDIA_BYTES, 8 * 1024 * 1024);
  assert.throws(() => validateAutoResponseUploadMetadata({
    size: MAX_AUTORESPONSE_MEDIA_BYTES + 1,
    contentType: "image/gif"
  }), /8 MB or smaller/i);
  assert.throws(() => validateAutoResponseUploadMetadata({
    size: 1024,
    contentType: "application/pdf"
  }), /Supported attachments/i);
  assert.deepEqual(validateAutoResponseUploadMetadata({
    size: 1024,
    contentType: "video/mp4"
  }), { mimeType: "video/mp4", extension: ".mp4" });
});

test("member mention trigger can target one exact user ID or Discord mention", () => {
  const mentions = { size: 2, has: (id) => ["111111111111111111", "222222222222222222"].includes(id) };
  const msg = message("hello <@111111111111111111>", { mentions: { users: mentions } });
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: "<@111111111111111111>" }), msg), true);
  const nicknameMention = message("hello <@!111111111111111111>", { mentions: { users: mentions } });
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: "<@!111111111111111111>" }), nicknameMention), true);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: "333333333333333333" }), msg), false);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: "" }), msg), false);
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention" }), message("no ping")), false);
});

test("member-mention trigger requires a literal mention token, not Discord's reply-derived parsed mention", () => {
  const targetId = "111111111111111111";
  const replyOnly = message("", {
    reference: { messageId: "message-id" },
    mentions: { users: { size: 1, has: (id) => id === targetId }, repliedUser: { id: targetId } }
  });
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: targetId }), replyOnly), false);
  const explicit = message("hey <@" + targetId + ">", {
    reference: { messageId: "message-id" },
    mentions: { users: { size: 1, has: (id) => id === targetId }, repliedUser: { id: targetId } }
  });
  assert.equal(matchesAutoResponseRule(rule({ matchType: "user_mention", trigger: targetId }), explicit), true);
});


test("autoresponder finds uploaded media through discord.js and raw modal resolution", () => {
  const attachment = { id: "123", url: "https://cdn.discordapp.com/file.png", content_type: "image/png" };
  assert.equal(uploadedAttachment({ fields: { getUploadedFiles: () => ({ first: () => attachment }) } }), attachment);
  assert.equal(uploadedAttachment({ fields: {
    fields: new Map([["media", { type: 19, values: ["123"] }]]),
    resolved: { attachments: new Map([["123", attachment]]) }
  } }), attachment);
  assert.equal(uploadedAttachment({ fields: {
    components: [{ component: { custom_id: "media", values: ["123"] } }],
    resolved: { attachments: { "123": attachment } }
  } }), attachment);
  assert.equal(uploadedAttachment({ fields: { getUploadedFiles: () => null } }), null);
});
