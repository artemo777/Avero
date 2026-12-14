import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { createGamePanel, renderBalance, renderCollectionSets, renderInventory, renderItemDetails, renderShop } from "../src/bot/game-ui.js";
import { getCollectibleAssetId, listAssets } from "../averoui/assets.js";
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

test("retired badge detail is archived and cannot be purchased", async () => {
  const response = await renderItemDetails(fakePrisma([], 500), "guild-1", "user-1", "vault_badge", 0);
  const json = panel(response);
  assert.match(allText(json), /Legacy collectible archived/);
  assert.doesNotMatch(allText(json), /300 coins/);
  assert.equal(buttons(json).some((entry) => entry.custom_id === "avero|user-1|buy|vault_badge"), false);
});

test("shop stays within Discord container limits across paginated item cards", async () => {
  const response = await renderShop(fakePrisma(["neon_badge"]), "guild-1", "user-1");
  const json = panel(response);
  const componentIds = buttons(json).map((entry) => entry.custom_id);
  assert.equal(componentIds.filter((id) => id.startsWith("avero|user-1|item|")).length, 3);
  assert.equal(componentIds.filter((id) => id.startsWith("avero|user-1|buy|")).length, 0, "shop listings must open a preview instead of purchasing immediately");
  assert.equal(json.components.filter((component) => component.type === 9).length, 3);
  assert.equal(response.files.length, 3);
  const categoryRow = json.components.find((component) => component.type === 1 && component.components.some((child) => child.type === 3));
  assert.ok(categoryRow, "shop must show a category selection menu");
  assert.equal(categoryRow.components[0].placeholder, "Browse shop categories");
  assert.deepEqual(categoryRow.components[0].options.map((option) => option.value), ["all", "featured", "cosmetics", "tools", "coins", "gems"]);
  assert.ok(response.files.every((file) => file.name.startsWith("avero-collectible-") && file.name.endsWith(".gif")));
  assert.equal(buttons(json).some((entry) => entry.custom_id.includes("vault_badge")), false);
  assert.equal(buttons(json).some((entry) => entry.custom_id.includes("neon_badge")), false);
  assert.equal(new Set(componentIds).size, componentIds.length, "shop must never send duplicate component custom IDs");
  assert.ok(json.components.every((component) => component.type !== 12));
  assert.ok(json.components.length <= 10, "shop panel must stay within Discord container component limits");
  assert.match(allText(json), /VIRTUAL ITEMS ONLY/);
  assert.ok(buttons(json).some((entry) => entry.custom_id === "avero|user-1|shop_page|all:1"));

  const secondPage = panel(await renderShop(fakePrisma(["neon_badge"]), "guild-1", "user-1", 1));
  assert.equal(secondPage.components.filter((component) => component.type === 9).length, 3);
  assert.equal(buttons(secondPage).filter((entry) => entry.custom_id.startsWith("avero|user-1|buy|")).length, 0);
  assert.ok(buttons(secondPage).some((entry) => entry.custom_id === "avero|user-1|item|cloud_specs:1:shop"));
  assert.ok(secondPage.components.length <= 10);

  const detail = panel(await renderItemDetails(fakePrisma([]), "guild-1", "user-1", "vault_badge", 0, "shop"));
  assert.ok(buttons(detail).some((entry) => entry.custom_id === "avero|user-1|shop"));
  assert.ok(!detail.components.some((component) => component.type === 12));
});

test("inventory displays catalog values and compact separators", async () => {
  const response = await renderInventory(fakePrisma(["archive_key", "library_card"]), "guild-1", "user-1");
  const json = panel(response);
  assert.match(allText(json), /Total Market Value:\*\* 350/);
  assert.match(allText(json), /Page Market Value:\*\* 350/);
  assert.ok(json.components.some((component) => component.type === 14));
});

test("inventory reports coin and gem market values separately", async () => {
  const response = await renderInventory(fakePrisma(["archive_key", "pixel_wings"]), "guild-1", "user-1");
  const text = allText(panel(response));
  assert.ok(text.includes("**Total Market Value:** 0 coins · 18 gems"));
  assert.ok(text.includes("**Page Market Value:** 0 coins · 18 gems"));
});

test("balance uses the same compact V2 container style", async () => {
  const response = await renderBalance(fakePrisma([], 117355), "guild-1", "user-1");
  const json = panel(response);
  assert.match(allText(json), /117,355/);
  assert.match(allText(json), /Earn coins/);
  assert.equal(json.components.filter((component) => component.type === 14).length, 2);
});

test("cosmetics shop category serves animated GIF previews before purchase", async () => {
  const response = await renderShop(fakePrisma([]), "guild-1", "user-1", 0, "cosmetics");
  assert.equal(response.files.length, 3);
  assert.ok(response.files.every((file) => file.name.endsWith(".gif")));
  const detail = await renderItemDetails(fakePrisma([]), "guild-1", "user-1", "prism_crown", 0, "shop");
  assert.equal(detail.files.length, 1);
  assert.equal(detail.files[0].name, "avero-item-preview.gif");
  const detailPanel = panel(detail);
  const previewSection = detailPanel.components.find((component) => component.type === 9);
  assert.equal(previewSection?.accessory?.media?.url, "attachment://avero-item-preview.gif");
});
