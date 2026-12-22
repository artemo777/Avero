import test from "node:test";
import assert from "node:assert/strict";
import { getFlaticonEmoji, getServerEmoji, listServerEmojis, setServerEmojis, runWithGuildEmojiContext, removeServerEmojis } from "../averoui/server-emojis.js";
import { FLATICON_ICONS } from "../averoui/flaticon-icons.js";

test("server emoji registry resolves semantic purposes and preserves animated markup", () => {
  setServerEmojis([
    { id: "12345678901234567", name: "avero_coin", animated: false, available: true },
    { id: "12345678901234568", name: "rare_gem", animated: true, available: true },
    { id: "12345678901234569", name: "badge", animated: false, available: true }
  ]);
  assert.equal(getServerEmoji("coin"), "<:avero_coin:12345678901234567>");
  assert.equal(getServerEmoji("gem-rare"), "<a:rare_gem:12345678901234568>");
  assert.equal(getServerEmoji("badge"), "<:badge:12345678901234569>");
  assert.equal(getServerEmoji("success", "✔️"), "✔️");
  assert.equal(getServerEmoji("coin", "🪙"), "<:avero_coin:12345678901234567>");
  assert.equal(listServerEmojis().length, 3);
});

test("every supplied Flaticon key resolves to its native animated server emoji name", () => {
  const entries = Object.keys(FLATICON_ICONS);
  const emojis = entries.map((key, index) => ({
    id: String(15700000000000000n + BigInt(index)),
    name: "avero_" + key.replaceAll("-", "_"),
    animated: true,
    available: true
  }));
  setServerEmojis(emojis);
  for (const [index, key] of entries.entries()) {
    const expectedName = "avero_" + key.replaceAll("-", "_");
    const expectedId = String(15700000000000000n + BigInt(index));
    assert.equal(getFlaticonEmoji(key), "<a:" + expectedName + ":" + expectedId + ">");
  }
  assert.equal(getFlaticonEmoji("not-a-real-icon", "fallback"), "fallback");
  setServerEmojis([]);
});

test("semantic aliases prefer the most contextually specific uploaded icon", () => {
  setServerEmojis([
    { id: "15710000000000001", name: "avero_money_cycle", animated: true, available: true },
    { id: "15710000000000002", name: "avero_coin_hand", animated: true, available: true },
    { id: "15710000000000003", name: "avero_flame", animated: true, available: true },
    { id: "15710000000000004", name: "avero_calendar", animated: true, available: true }
  ]);
  assert.equal(getServerEmoji("coin"), "<a:avero_coin_hand:15710000000000002>");
  assert.equal(getServerEmoji("daily"), "<a:avero_calendar:15710000000000004>");
  setServerEmojis([]);
});

test("matches complete semantic tokens without confusing similar names", () => {
  setServerEmojis([
    { id: "12345678901234570", name: "uncommon_gem", available: true },
    { id: "12345678901234575", name: "common_gem", available: true },
    { id: "12345678901234571", name: "coinflip", available: true },
    { id: "12345678901234572", name: "shop_cart", available: true },
    { id: "12345678901234573", name: "avero_daily_gift", available: true }
  ]);
  assert.equal(getServerEmoji("gem-common", "fallback"), "<:common_gem:12345678901234575>");
  assert.equal(getServerEmoji("coin", "fallback"), "fallback");
  assert.equal(getServerEmoji("shop", "fallback"), "<:shop_cart:12345678901234572>");
  assert.equal(getServerEmoji("daily", "fallback"), "<:avero_daily_gift:12345678901234573>");
});

test("refreshing the registry removes emojis that are no longer available", () => {
  setServerEmojis([{ id: "12345678901234567", name: "coin", available: true }]);
  assert.equal(getServerEmoji("coin"), "<:coin:12345678901234567>");
  setServerEmojis([]);
  assert.equal(getServerEmoji("coin", "◉"), "◉");
  assert.deepEqual(listServerEmojis(), []);
});


test("shop item emoji purposes recognize common server emoji names", () => {
  setServerEmojis([
    { id: "12345678901234580", name: "avero_pin", available: true },
    { id: "12345678901234581", name: "archive_key", available: true },
    { id: "12345678901234582", name: "founders_medal", available: true }
  ]);
  assert.equal(getServerEmoji("neon_badge", "fallback"), "<:avero_pin:12345678901234580>");
  assert.equal(getServerEmoji("vault_badge", "fallback"), "<:archive_key:12345678901234581>");
  assert.equal(getServerEmoji("avero_relic", "fallback"), "<:founders_medal:12345678901234582>");
  setServerEmojis([]);
});

test("Avero shared emoji names map to their matching command purposes", () => {
  const names = [
    "goldenspincoin", "orbsparklegemstone", "timer", "timersand", "verify",
    "duck_lesgo", "platewwin", "bag", "crown", "icon", "unlock", "check",
    "slow_siren", "exclamation", "vipgif", "dmforsupport_ids", "adminroleicon",
    "bluemodroleicon", "staffroleicon", "staff", "alertastaff2000", "wavey",
    "rainbowwemoji", "bughunter", "easydot_ids", "trade_ids", "bhacker"
  ];
  setServerEmojis(names.map((name, index) => ({
    id: String(15693790000000000n + BigInt(index)),
    name,
    animated: ["duck_lesgo", "platewwin", "timer", "timersand", "verify", "slow_siren", "vipgif", "staff", "alertastaff2000", "rainbowwemoji"].includes(name),
    available: true
  })));
  const expected = [
    ["coin", "goldenspincoin"], ["gem-currency", "orbsparklegemstone"],
    ["daily", "timer"], ["work", "timersand"], ["contracts", "verify"],
    ["game", "duck_lesgo"], ["win", "platewwin"], ["inventory", "bag"],
    ["crown", "crown"], ["brand-mark-svg", "icon"], ["vault", "unlock"],
    ["check", "check"], ["error", "slow_siren"], ["warning", "exclamation"],
    ["vip", "vipgif"], ["support", "dmforsupport_ids"], ["admin", "adminroleicon"],
    ["moderator", "bluemodroleicon"], ["staff", "staffroleicon"],
    ["staff-member", "staff"], ["staff-alert", "alertastaff2000"],
    ["welcome", "wavey"], ["celebration", "rainbowwemoji"], ["bughunter", "bughunter"], ["bullet", "easydot_ids"], ["money-request", "trade_ids"], ["diagnostics", "bhacker"]
  ];
  for (const [purpose, name] of expected) {
    const emoji = names.indexOf(name);
    const id = String(15693790000000000n + BigInt(emoji));
    const animated = ["duck_lesgo", "platewwin", "timer", "timersand", "verify", "slow_siren", "vipgif", "staff", "alertastaff2000", "rainbowwemoji"].includes(name);
    assert.equal(getServerEmoji(purpose, "fallback"), "<" + (animated ? "a" : "") + ":" + name + ":" + id + ">");
  }
  setServerEmojis([]);
});

test("reputation purposes resolve the dedicated Avero heart, positive, and negative-vote emojis", () => {
  setServerEmojis([
    { id: "15720000000000001", name: "avero_heart", animated: true, available: true },
    { id: "15720000000000002", name: "avero_thumbs_up", animated: true, available: true },
    { id: "15720000000000003", name: "avero_thumbs_down", animated: true, available: true }
  ]);
  assert.equal(getServerEmoji("reputation", "♥"), "<a:avero_heart:15720000000000001>");
  assert.equal(getServerEmoji("reputation-positive", "🟩"), "<a:avero_thumbs_up:15720000000000002>");
  assert.equal(getServerEmoji("reputation-negative", "👎"), "<a:avero_thumbs_down:15720000000000003>");
  setServerEmojis([]);
});


test("reputation negative icon falls back to a real Unicode thumbs-down when no custom emoji exists", () => {
  setServerEmojis([]);
  assert.equal(getServerEmoji("reputation-negative", "👎"), "👎");
  assert.equal(getServerEmoji("reputation-positive", "👍"), "👍");
});


test("guild emoji registries never leak custom emoji IDs across servers", async () => {
  setServerEmojis([{ id: "12345678901234581", name: "avero_coin", available: true }], "guild-a");
  setServerEmojis([{ id: "12345678901234582", name: "avero_gem", available: true }], "guild-b");
  await runWithGuildEmojiContext("guild-a", async () => {
    assert.equal(getServerEmoji("coin", "🪙"), "<:avero_coin:12345678901234581>");
    assert.equal(getServerEmoji("gem", "💎"), "💎");
  });
  await runWithGuildEmojiContext("guild-b", async () => {
    assert.equal(getServerEmoji("coin", "🪙"), "🪙");
    assert.equal(getServerEmoji("gem", "💎"), "<:avero_gem:12345678901234582>");
  });
  assert.equal(removeServerEmojis("guild-a"), true);
  await runWithGuildEmojiContext("guild-a", async () => {
    assert.equal(getServerEmoji("coin", "🪙"), "🪙");
  });
});
