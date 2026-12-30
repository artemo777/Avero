import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { createGamePanel, renderBalance, renderCollectionSets, renderInventory, renderItemDetails, renderShop } from "../src/bot/game-ui.js";
import { getCollectibleAssetId, getAsset, listAssets } from "../averoui/assets.js";
import { renderRegisteredAsset } from "../averoui/render-asset.js";
import { setServerEmojis } from "../averoui/server-emojis.js";
import { SHOP_ITEMS } from "../src/bot/shop-catalog.js";


function fakePrisma(itemIds = [], balance = 800) {
  const prisma = {
    currencyPurchase: {
      findMany: async () => itemIds.map((itemId, index) => ({ itemId, purchasedAt: new Date(index) })),
      findUnique: async ({ where }) => itemIds.includes(where.guildId_userId_itemId.itemId)
        ? { itemId: where.guildId_userId_itemId.itemId } : null
    },
    currencyAccount: {
      findUnique: async () => ({ balance, dailyStreak: 0 })
    },
    currencyTransaction: { groupBy: async () => [] },
    memberProfile: {
      findUnique: async () => null
    },
    memberTitle: {
      records: new Map(),
      findMany: async () => [...prisma.memberTitle.records.values()],
      findUnique: async ({ where }) => {
        const key = where.guildId_userId_titleId.titleId;
        return prisma.memberTitle.records.get(key) ?? null;
      },
      upsert: async ({ create }) => {
        const row = { ...create };
        prisma.memberTitle.records.set(create.titleId, row);
        return row;
      },
      create: async ({ data }) => {
        const row = { ...data, titleId: data.titleId };
        prisma.memberTitle.records.set(data.titleId, row);
        return row;
      }
    }
  };
  return prisma;
}
function panel(response) {
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  return response.components[0].toJSON();
}
function allText(json) {
  return json.components.flatMap((component) => component.type === 10 ? [component.content] :
    component.type === 9 ? component.components.filter((part) => part.type === 10).map((part) => part.content) : []
  ).join("\n");
}
function buttons(json) {
  return json.components.filter((component) => component.type === 1).flatMap((row) => row.components);
}

test("gem shop category filters gem-priced items and shows a separate gem balance", async () => {
  const response = await renderShop({
    ...fakePrisma([]),
    currencyAccount: { findUnique: async () => ({ balance: 1200, gemBalance: 7 }) }
  }, "guild-1", "user-1", 0, "gems");
  const json = panel(response);
  assert.match(allText(json), /\*\*7 gems\*\*/);
  assert.match(allText(json), /\*\*Gems Shop\*\* · 15 items/);
  assert.equal(response.files.length, 1);
  assert.equal(response.files[0].name, "avero-shop-grid.png");
  assert.doesNotMatch(allText(json), /Circuit Vanguard/);
  const ids = buttons(json).map((entry) => entry.custom_id);
  assert.equal(new Set(ids).size, ids.length);
});

test("registered asset IDs are unique", () => {
  const ids = listAssets().map((asset) => asset.id);
  assert.equal(new Set(ids).size, ids.length, "each registered asset must have a unique ID");
});

test("shop catalogue entries resolve to local product artwork", () => {
  for (const item of SHOP_ITEMS) {
    assert.ok(getCollectibleAssetId(item.id, item.category), item.id + " has a category artwork fallback");
  }
  assert.equal(getCollectibleAssetId("neon_badge"), "collectible-neon-badge");
  assert.equal(getCollectibleAssetId("other_badge", "badges"), "collectible-archive-key");
  assert.equal(getCollectibleAssetId("other_cosmetic", "cosmetics"), "collectible-prism-crown");
  assert.equal(getCollectibleAssetId("other_tool", "tools"), "collectible-archive-key");
  assert.equal(getCollectibleAssetId("other_coin", "coins"), "coin");
});

test("wallet buttons use valid Unicode fallbacks instead of custom emoji markup", async () => {
  setServerEmojis([
    { id: "12345678901234567", name: "avero_coin", available: true },
    { id: "12345678901234568", name: "avero_shop", available: true },
    { id: "12345678901234569", name: "avero_inventory", available: true }
  ]);
  try {
    const json = panel(await renderBalance(fakePrisma([], 321), "guild-1", "user-1"));
    const wallet = buttons(json).find((entry) => entry.label === "Wallet");
    assert.equal(wallet.emoji.name, "🪙");
    for (const entry of buttons(json)) {
      assert.ok(!entry.emoji?.name?.startsWith("<"), "button emoji must not contain Discord message markup");
    }
    assert.match(allText(json), /<:avero_coin:12345678901234567>/);
  } finally {
    setServerEmojis([]);
  }
});

test("unmapped custom component emojis fall back to a valid Unicode emoji", () => {
  const json = createGamePanel({
    title: "Emoji fallback",
    description: "Test",
    buttons: [{ customId: "emoji-test", label: "Test", emoji: "<:unmapped_icon:12345678901234567>" }]
  }).toJSON();
  const button = json.components.find((component) => component.type === 1)?.components[0];
  assert.equal(button.emoji.name, "🗺️");
});

test("completed collection sets persist their title entitlement immediately", async () => {
  const prisma = fakePrisma(["archive_key", "library_card", "field_notebook"]);
  await renderCollectionSets(prisma, "guild-1", "user-1");
  assert.ok(prisma.memberTitle.records.has("archive_keeper"));
  assert.ok(!prisma.memberTitle.records.has("circuit_breaker"));
  assert.ok(!prisma.memberTitle.records.has("moonlit_curator"));
});


test("every frame and avatar decoration has distinct registered shop artwork", async () => {
  const cosmetics = SHOP_ITEMS.filter((item) => item.category === "cosmetics");
  const assetIds = cosmetics.map((item) => getCollectibleAssetId(item.id));
  assert.equal(new Set(assetIds).size, cosmetics.length, "cosmetic artwork must not fall back to repeated category art");
  for (const assetId of assetIds) {
    const asset = getAsset(assetId);
    assert.ok(asset?.path, assetId + " must resolve to a registered local asset");
    const png = await renderRegisteredAsset(assetId, 48);
    assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a", assetId);
  }
});


test("all 25 profile badges have unique local artwork that rasterizes to small PNG icons", async () => {
  const badges = SHOP_ITEMS.filter((item) => item.category === "legacy_badges");
  assert.equal(badges.length, 25, "the badge collection must contain exactly 25 designs");
  const assetIds = badges.map((item) => getCollectibleAssetId(item.id));
  assert.equal(new Set(assetIds).size, 25, "every badge must have its own artwork");
  for (const assetId of assetIds) {
    const asset = getAsset(assetId);
    assert.ok(asset?.path, assetId + " must resolve to a local asset");
    const png = await renderRegisteredAsset(assetId, 64);
    assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a", assetId + " must rasterize to PNG");
  }
});
