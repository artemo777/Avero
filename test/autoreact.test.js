import assert from "node:assert/strict";
import test from "node:test";
import { getExplicitlyMentionedUserIds, handleAutoReactionMessage, normalizeReactionEmoji, selectAutoReactionPerkEmojis } from "../src/bot/auto-reactions.js";

let nextGuildId = 10000000000000000n;
function makePrisma({ enabled = true, ignoredChannelIds = [], perks = [] } = {}) {
  return {
    autoReactionSetting: {
      findUnique: async () => ({
        guildId: String(nextGuildId),
        emoji: null,
        enabled,
        ignoredChannelIds
      })
    },
    autoReactionRolePerk: {
      findMany: async () => perks
    }
  };
}
function makeMessage({
  mentions = 1,
  mentionedUserIds = [],
  roles = [],
  existingReactions = [],
  permission = true,
  bot = false,
  webhookId = null,
  system = false,
  authorId = "30000000000000001",
  channelId = "20000000000000001",
  parentId = null,
  content = "",
  repliedUserId = null
} = {}) {
  nextGuildId += 1n;
  const added = [];
  return {
    added,
    message: {
      guildId: String(nextGuildId),
      guild: { members: { me: {} } },
      author: { bot, id: authorId },
      content,
      reference: repliedUserId ? { messageId: "reply-message" } : null,
      webhookId,
      system,
      channelId,
      member: { roles: { cache: new Set(roles) } },
      mentions: { users: { size: mentions, has: (id) => mentionedUserIds.includes(id) } },
      reactions: { cache: existingReactions },
      channel: { parentId, permissionsFor: () => ({ has: () => permission }) },
      react: async (emoji) => { added.push(emoji); }
    }
  };
}

test("accepts a single Unicode emoji, flags and keycaps", () => {
  assert.deepEqual(normalizeReactionEmoji("🔥"), { kind: "unicode", value: "🔥" });
  assert.equal(normalizeReactionEmoji("🇩🇰").kind, "unicode");
  assert.equal(normalizeReactionEmoji("1️⃣").kind, "unicode");
});

test("accepts server custom emoji syntax", () => {
  assert.deepEqual(normalizeReactionEmoji("<:avero:12345678901234567>"), {
    kind: "custom",
    id: "12345678901234567",
    value: "<:avero:12345678901234567>"
  });
});

test("rejects text, multiple emoji and malformed custom emoji", () => {
  assert.throws(() => normalizeReactionEmoji("hello"), /standard emoji/);
  assert.throws(() => normalizeReactionEmoji("🔥😂"), /exactly one emoji/);
  assert.throws(() => normalizeReactionEmoji("🔥 hello"), /one emoji/);
  assert.throws(() => normalizeReactionEmoji("<:outside:123>"), /standard emoji/);
});

test("does not react when a personal perk owner is neither the author nor mentioned", async () => {
  const { message, added } = makeMessage({ mentions: 0, roles: [] });
  const prisma = makePrisma({ perks: [{ roleId: null, userId: "30000000000000009", emoji: "🛡️" }] });
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));
  try {
    assert.equal(await handleAutoReactionMessage(message, prisma), false);
  } finally {
    console.warn = originalWarn;
  }
  assert.deepEqual(added, []);
  assert.equal(warnings.length, 0);
});

test("adds every matching role emoji to a user-mention message", async () => {
  const { message, added } = makeMessage({ roles: ["staff", "booster"] });
  const prisma = makePrisma({
    perks: [
      { roleId: "staff", emoji: "🛡️" },
      { roleId: "booster", emoji: "💎" },
      { roleId: "donor", emoji: "💰" }
    ]
  });
  assert.equal(await handleAutoReactionMessage(message, prisma), true);
  assert.deepEqual(added, ["🛡️", "💎"]);
});

test("adds duplicate emoji only once when multiple roles share it", async () => {
  const { message, added } = makeMessage({ roles: ["staff", "helper"] });
  const prisma = makePrisma({
    perks: [
      { roleId: "staff", emoji: "⭐" },
      { roleId: "helper", emoji: "⭐" }
    ]
  });
  assert.equal(await handleAutoReactionMessage(message, prisma), true);
  assert.deepEqual(added, ["⭐"]);
});

test("does not react when the feature is disabled or the channel is ignored", async () => {
  const disabled = makeMessage({ roles: ["staff"] });
  assert.equal(await handleAutoReactionMessage(
    disabled.message,
    makePrisma({ enabled: false, perks: [{ roleId: "staff", emoji: "🛡️" }] })
  ), false);
  assert.deepEqual(disabled.added, []);

  const ignored = makeMessage({ roles: ["staff"] });
  assert.equal(await handleAutoReactionMessage(
    ignored.message,
    makePrisma({ ignoredChannelIds: [ignored.message.channelId], perks: [{ roleId: "staff", emoji: "🛡️" }] })
  ), false);
  assert.deepEqual(ignored.added, []);
});

test("ignored forum parent channels also suppress reactions in their threads", async () => {
  const forumId = "20000000000000002";
  const { message, added } = makeMessage({ roles: ["staff"], parentId: forumId });
  const prisma = makePrisma({
    ignoredChannelIds: [forumId],
    perks: [{ roleId: "staff", emoji: "🛡️" }]
  });
  assert.equal(await handleAutoReactionMessage(message, prisma), false);
  assert.deepEqual(added, []);
});

test("does not add an emoji already applied by Avero", async () => {
  const existing = { me: true, emoji: { toString: () => "🛡️" } };
  const { message, added } = makeMessage({ roles: ["staff"], existingReactions: [existing] });
  const prisma = makePrisma({ perks: [{ roleId: "staff", emoji: "🛡️" }, { roleId: "staff2", emoji: "💎" }] });
  assert.equal(await handleAutoReactionMessage(message, prisma), false);
  assert.deepEqual(added, []);
});

test("skips reaction attempts and reports missing Add Reactions permission", async () => {
  const { message, added } = makeMessage({ roles: ["staff"], permission: false });
  const prisma = makePrisma({ perks: [{ roleId: "staff", emoji: "🛡️" }] });
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));
  try {
    assert.equal(await handleAutoReactionMessage(message, prisma), false);
  } finally {
    console.warn = originalWarn;
  }
  assert.deepEqual(added, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /needs Add Reactions/);
});

test("adds a configured user emoji to that user’s ordinary messages", async () => {
  const { message, added } = makeMessage({ roles: [], authorId: "30000000000000001" });
  const prisma = makePrisma({ perks: [{ roleId: null, userId: "30000000000000001", emoji: "🌟" }] });
  assert.equal(await handleAutoReactionMessage(message, prisma), true);
  assert.deepEqual(added, ["🌟"]);
});

test("combines the author’s role and personal perks without duplicate reactions", async () => {
  const { message, added } = makeMessage({ roles: ["staff"], authorId: "30000000000000001" });
  const prisma = makePrisma({ perks: [
    { roleId: "staff", userId: null, emoji: "⭐" },
    { roleId: null, userId: "30000000000000001", emoji: "💜" },
    { roleId: null, userId: "30000000000000002", emoji: "🔥" }
  ] });
  assert.equal(await handleAutoReactionMessage(message, prisma), true);
  assert.deepEqual(added, ["⭐", "💜"]);
});

test("adds a personal reaction perk when another member explicitly mentions its owner", async () => {
  const { message, added } = makeMessage({
    roles: [],
    authorId: "30000000000000002",
    mentions: 1,
    mentionedUserIds: ["30000000000000001"],
    content: "hello <@30000000000000001>"
  });
  const prisma = makePrisma({
    perks: [{ roleId: null, userId: "30000000000000001", emoji: "🌟" }]
  });
  assert.equal(await handleAutoReactionMessage(message, prisma), true);
  assert.deepEqual(added, ["🌟"]);
});

test("role perks also react to ordinary messages without user mentions", async () => {
  const { message, added } = makeMessage({ mentions: 0, roles: ["staff"] });
  const prisma = makePrisma({ perks: [{ roleId: "staff", emoji: "🛡️" }] });
  assert.equal(await handleAutoReactionMessage(message, prisma), true);
  assert.deepEqual(added, ["🛡️"]);
});

test("reply-derived Discord mentions do not trigger personal mention perks", async () => {
  const ownerId = "30000000000000001";
  const { message, added } = makeMessage({
    authorId: "30000000000000002",
    mentions: 1,
    mentionedUserIds: [ownerId],
    repliedUserId: ownerId,
    content: "Thanks for the help!"
  });
  const prisma = makePrisma({ perks: [{ roleId: null, userId: ownerId, emoji: "🌟", triggerMode: "mention" }] });
  assert.equal(await handleAutoReactionMessage(message, prisma), false);
  assert.deepEqual(added, []);
});

test("personal mention mode requires a literal mention token in message content", () => {
  const ownerId = "30000000000000001";
  assert.deepEqual(getExplicitlyMentionedUserIds("reply text only", [{ userId: ownerId }]), new Set());
  assert.deepEqual(getExplicitlyMentionedUserIds("hello <@!" + ownerId + ">", [{ userId: ownerId }]), new Set([ownerId]));
});

test("personal reaction modes independently select mention, every-message, and both", () => {
  const ownerId = "30000000000000001";
  const perks = [
    { userId: ownerId, emoji: "1", triggerMode: "mention" },
    { userId: ownerId, emoji: "2", triggerMode: "every" },
    { userId: ownerId, emoji: "3", triggerMode: "both" }
  ];
  assert.deepEqual(selectAutoReactionPerkEmojis(perks, new Set(), new Set(), ownerId), ["2", "3"]);
  assert.deepEqual(selectAutoReactionPerkEmojis(perks, new Set(), new Set([ownerId]), "other"), ["1", "3"]);
  assert.deepEqual(selectAutoReactionPerkEmojis(perks, new Set(), new Set([ownerId]), ownerId), ["1", "2", "3"]);
});

test("legacy personal perks default to both without treating reply metadata as a mention", async () => {
  const ownerId = "30000000000000001";
  const { message, added } = makeMessage({
    authorId: "30000000000000002",
    mentions: 1,
    mentionedUserIds: [ownerId],
    repliedUserId: ownerId,
    content: "reply only"
  });
  const prisma = makePrisma({ perks: [{ roleId: null, userId: ownerId, emoji: "🌟" }] });
  assert.equal(await handleAutoReactionMessage(message, prisma), false);
  assert.deepEqual(added, []);
});
