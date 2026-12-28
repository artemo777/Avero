import test from "node:test";
import assert from "node:assert/strict";
import { normalizeReactionEmoji, resolveSharedCustomEmoji, selectAutoReactionPerkEmojis } from "../src/bot/auto-reactions.js";

test("normalizes common Discord emoji shortcodes", () => {
  assert.deepEqual(normalizeReactionEmoji(":rainbow_flag:"), { kind: "unicode", value: "🏳️‍🌈" });
  assert.equal(normalizeReactionEmoji(":heart:").value, "❤️");
  assert.equal(normalizeReactionEmoji(":fire:").value, "🔥");
});

test("unknown emoji shortcodes fail with a useful message", () => {
  assert.throws(() => normalizeReactionEmoji(":not_a_real_emoji:"), /shortcode is not recognized/i);
});

test("keeps accepting Unicode and custom Discord emoji markup", () => {
  assert.equal(normalizeReactionEmoji("🔥").value, "🔥");
  assert.deepEqual(normalizeReactionEmoji("<a:party_blob:123456789012345678>"), {
    kind: "custom", id: "123456789012345678", value: "<a:party_blob:123456789012345678>"
  });
});

test("resolves an available custom emoji from any cached mutual server", () => {
  const emoji = { id: "123456789012345678", available: true };
  const client = { guilds: { cache: new Map([
    ["first", { emojis: { cache: new Map() } }],
    ["second", { emojis: { cache: new Map([[emoji.id, emoji]]) } }]
  ]) } };
  assert.equal(resolveSharedCustomEmoji(client, emoji.id), emoji);
  assert.equal(resolveSharedCustomEmoji(client, "999999999999999999"), null);
});

test("accepts a bare custom emoji ID", () => {
  assert.deepEqual(normalizeReactionEmoji("123456789012345678"), {
    kind: "custom", id: "123456789012345678", value: "123456789012345678"
  });
});

test("personal reaction perks trigger when the configured member is mentioned", () => {
  const perks = [
    { userId: "11111111111111111", roleId: null, emoji: "🌟" },
    { userId: "22222222222222222", roleId: null, emoji: "🔥" },
    { userId: null, roleId: "33333333333333333", emoji: "💎" }
  ];
  const roles = new Set(["33333333333333333"]);
  const mentioned = new Set(["11111111111111111"]);
  assert.deepEqual(selectAutoReactionPerkEmojis(perks, roles, mentioned), ["🌟", "💎"]);
});

test("a personal reaction perk also triggers on its owner’s ordinary messages", () => {
  const perks = [{ userId: "11111111111111111", roleId: null, emoji: "🌟" }];
  assert.deepEqual(selectAutoReactionPerkEmojis(perks, new Set(), new Set(), "11111111111111111"), ["🌟"]);
});
