import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags } from "discord.js";
import { getCurrencyPurchases, purchaseCurrencyItem } from "../src/db/currency-repository.js";
import { buyCommand } from "../src/bot/commands/buy.js";
import { shopCommand, SHOP_ITEMS } from "../src/bot/commands/shop.js";
import { inventoryCommand } from "../src/bot/commands/inventory.js";
import { renderShop } from "../src/bot/game-ui.js";
import { getWeeklyFeaturedItems, SHOP_CATEGORIES } from "../src/bot/shop-catalog.js";
import { getAsset, getCollectibleAssetId } from "../averoui/assets.js";
import { renderRegisteredAsset } from "../averoui/render-asset.js";

function panelText(response) {
  return response.components[0].toJSON().components.flatMap((component) =>
    component.type === 10 ? [component.content] :
    component.type === 9 ? component.components.map((part) => part.content) : []
  ).join("\n");
}

function createFakePrisma(initialBalance = 0) {
  const accounts = new Map();
  const purchases = new Map();
  const transactions = [];
  const keyOf = (guildId, userId) => guildId + ":" + userId;
  const purchaseKey = (guildId, userId, itemId) => keyOf(guildId, userId) + ":" + itemId;
  const prisma = {
    accounts, purchases, transactions,
    $transaction: (callback) => callback(prisma),
    currencyAccount: {
      async upsert({ where, create }) {
        const key = keyOf(where.guildId_userId.guildId, where.guildId_userId.userId);
        if (!accounts.has(key)) accounts.set(key, { ...create, balance: initialBalance, lastDailyAt: null });
        return accounts.get(key);
      },
      async findUnique({ where }) {
        const key = keyOf(where.guildId_userId.guildId, where.guildId_userId.userId);
        const account = accounts.get(key);
        return account ? { ...account } : null;
      },
      async updateMany({ where, data }) {
        const key = keyOf(where.guildId, where.userId);
        const account = accounts.get(key);
        if (!account || (where.balance?.gte !== undefined && account.balance < where.balance.gte)) {
          return { count: 0 };
        }
        if (data.balance?.decrement !== undefined) account.balance -= data.balance.decrement;
        return { count: 1 };
      }
    },
    currencyPurchase: {
      async findUnique({ where }) {
        const key = where.guildId_userId_itemId;
        return purchases.get(purchaseKey(key.guildId, key.userId, key.itemId)) ?? null;
      },
      async findMany({ where }) {
        const prefix = keyOf(where.guildId, where.userId) + ":";
        return [...purchases.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([, value]) => value)
          .sort((a, b) => a.purchasedAt - b.purchasedAt);
      },
      async create({ data }) {
        const key = purchaseKey(data.guildId, data.userId, data.itemId);
        if (purchases.has(key)) throw new Error("Unique purchase constraint");
        purchases.set(key, { ...data });
        return data;
      }
    },
    currencyTransaction: {
      async create({ data }) {
        transactions.push({ ...data });
        return data;
      }
    }
  };
  return prisma;
}


test("shop paginates compact category sections and keeps controls within Discord limits", async () => {
  const response = await renderShop(createFakePrisma(500), "guild-1", "user-1");
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  const panel = response.components[0].toJSON();
  const visibleShopItems = SHOP_ITEMS.filter((item) => !item.hidden);
  const firstPageItems = visibleShopItems.slice(0, 3);
  assert.equal(panel.components.filter((component) => component.type === 9).length, firstPageItems.length);
  assert.match(panelText(response), /SHOP \/ ALL ITEMS/);
  assert.match(panelText(response), /VIRTUAL ITEMS ONLY/);
  for (const item of firstPageItems) assert.match(panelText(response), new RegExp(item.name));
  for (const item of visibleShopItems.slice(3, 6)) assert.doesNotMatch(panelText(response), new RegExp(item.name));
  const rows = panel.components.filter((component) => component.type === 1);
  assert.equal(rows.length, firstPageItems.length + 2, "item controls, category selector, and navigation");
  const countNested = (component) => 1 + (component.components ?? []).reduce((sum, child) => sum + countNested(child), 0) + (component.accessory ? countNested(component.accessory) : 0);
  assert.ok(countNested(panel) <= 40, "shop stays within Discord's 40-component limit");
  const componentIds = rows.flatMap((row) => row.components.map((component) => component.custom_id).filter(Boolean));
  assert.equal(new Set(componentIds).size, componentIds.length, "all component custom IDs are unique");
  assert.ok(componentIds.includes("avero|user-1|shop_page|all:1"));
  const sections = panel.components.filter((component) => component.type === 9);
  for (const [index, section] of sections.slice(0, firstPageItems.length).entries()) {
    const extension = firstPageItems[index].category === "cosmetics" ? ".gif" : ".png";
    assert.equal(section.accessory?.media?.url, "attachment://avero-collectible-" + index + extension);
    assert.equal(panel.components[panel.components.indexOf(section) + 1]?.type, 1, "item controls immediately follow its thumbnail listing");
  }
  assert.equal(sections.length, firstPageItems.length);
  assert.ok(response.files.every((file) => file.name.startsWith("avero-collectible-")));

  const secondResponse = await renderShop(createFakePrisma(500), "guild-1", "user-1", 1);
  const secondPanel = secondResponse.components[0].toJSON();
  for (const item of visibleShopItems.slice(3, 6)) assert.match(panelText(secondResponse), new RegExp(item.name));
  assert.equal(secondPanel.components.filter((component) => component.type === 9).length, 3);
  assert.ok(secondPanel.components.length <= 10, "second shop page stays within Discord's container component limit");
  assert.ok(secondPanel.components.some((component) => component.type === 1 && component.components.some((button) => button.custom_id === "avero|user-1|shop_page|all:0")));
});


test("shop and buy command descriptions match the catalog experience", () => {
  assert.match(shopCommand.data.description, /category.*currency.*weekly picks/i);
  assert.match(buyCommand.data.description, /coins or gems/i);
});

test("shop tool category describes the current gameplay utilities", () => {
  const tools = SHOP_ITEMS.filter((item) => item.category === "tools");
  assert.ok(tools.some((item) => item.effect === "expanded_search"));
  assert.ok(tools.some((item) => item.effect === "work_bonus"));
  const category = SHOP_CATEGORIES.find((entry) => entry.id === "tools");
  assert.match(category.description, /gameplay utilities/i);
  assert.doesNotMatch(category.description, /future Avero features/i);
});

test("shop catalog has unique item IDs and positive prices", () => {
  assert.equal(new Set(SHOP_ITEMS.map((item) => item.id)).size, SHOP_ITEMS.length);
  for (const item of SHOP_ITEMS) assert.ok(item.price > 0);
});



test("every shop collectible has its own registered SVG artwork", () => {
  const catalogItems = SHOP_ITEMS.filter((item) => item.category !== "cosmetics");
  const assetIds = catalogItems.map((item) => getCollectibleAssetId(item.id, item.category));
  assert.equal(new Set(assetIds).size, catalogItems.length, "each non-cosmetic collectible uses distinct registered artwork");
  for (const [index, item] of catalogItems.entries()) {
    const asset = getAsset(assetIds[index]);
    assert.ok(asset, item.id + " resolves to a registered asset");
    assert.equal(asset.kind, "svg");
    assert.match(asset.path, new RegExp("collectible-" + item.id.replaceAll("_", "-") + "\\.svg$"));
  }
  assert.equal(SHOP_ITEMS.filter((item) => item.effect === "profile_frame").length, 36);
  assert.equal(SHOP_ITEMS.filter((item) => item.effect === "avatar_decoration").length, 25);
  assert.equal(SHOP_ITEMS.filter((item) => item.effect === "profile_frame" && item.animated === true).length > 0, true);
  assert.equal(SHOP_ITEMS.filter((item) => item.effect === "profile_frame" && item.animated === false).length > 0, true);
});

test("every shop SVG can be rendered into a Discord-ready PNG", async () => {
  const catalogItems = SHOP_ITEMS.filter((item) => item.category !== "cosmetics");
  const assetIds = catalogItems.map((item) => getCollectibleAssetId(item.id, item.category));
  for (const [index, item] of catalogItems.entries()) {
    const png = await renderRegisteredAsset(assetIds[index], 64);
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", item.id + " renders as PNG");
    assert.ok(png.length > 100, item.id + " produces non-empty artwork");
  }
});

test("purchase deducts coins once and writes both inventory and ledger entries", async () => {
  const prisma = createFakePrisma(500);
  const now = new Date("2026-10-28T12:00:00.000Z");
  const item = SHOP_ITEMS.find((entry) => !entry.hidden && entry.currency === "coins" && entry.price <= 500);
  const result = await purchaseCurrencyItem(prisma, "lightx", "user-1", item.id, item.price, { now });

  assert.equal(result.purchased, true);
  assert.equal(result.account.balance, 500 - item.price);
  assert.deepEqual(await getCurrencyPurchases(prisma, "lightx", "user-1"), [{
    guildId: "__avero_global__", userId: "user-1", itemId: item.id, purchasedAt: now
  }]);
  assert.equal(prisma.transactions.length, 1);
  assert.equal(prisma.transactions[0].amount, -item.price);
  assert.equal(prisma.transactions[0].type, "shop_purchase");
});

test("purchase refuses insufficient funds and repeated purchases without charging", async () => {
  const prisma = createFakePrisma(100);
  const item = SHOP_ITEMS.find((entry) => !entry.hidden && entry.currency === "coins" && entry.price <= 500);
  const poor = await purchaseCurrencyItem(prisma, "lightx", "user-2", item.id, item.price);
  assert.equal(poor.purchased, false);
  assert.equal(poor.reason, "insufficient_funds");
  assert.equal(poor.account.balance, 100);
  assert.equal(prisma.transactions.length, 0);

  const richPrisma = createFakePrisma(500);
  const first = await purchaseCurrencyItem(richPrisma, "lightx", "user-3", item.id, item.price);
  const second = await purchaseCurrencyItem(richPrisma, "lightx", "user-3", item.id, item.price);
  assert.equal(first.purchased, true);
  assert.equal(second.purchased, false);
  assert.equal(second.reason, "owned");
  assert.equal(second.account.balance, 500 - item.price);
  assert.equal(richPrisma.transactions.length, 1);
});

test("shop and buy commands require database context and reject direct messages", async () => {
  const replies = [];
  const interaction = {
    guildId: null,
    user: { id: "user-4" },
    options: { getString: () => SHOP_ITEMS.find((entry) => !entry.hidden && entry.currency === "coins" && entry.price <= 500).id },
    async deferReply() {},
    async editReply(payload) { replies.push(payload); },
    async reply(payload) { replies.push(payload); }
  };
  await shopCommand.execute(interaction, { prisma: createFakePrisma() });
  await buyCommand.execute(interaction, { prisma: createFakePrisma() });
  assert.equal(replies.length, 2);
  assert.ok(replies.every((reply) => reply.flags === MessageFlags.Ephemeral));
  await assert.rejects(shopCommand.execute(interaction), /requires a database/);
  await assert.rejects(buyCommand.execute(interaction), /requires a database/);
});


test("inventory displays owned collectibles and handles an empty collection", async () => {
  const prisma = createFakePrisma(500);
  const item = SHOP_ITEMS.find((entry) => !entry.hidden && entry.currency === "coins" && entry.price <= 500);
  await purchaseCurrencyItem(prisma, "lightx", "user-5", item.id, item.price);
  const replies = [];
  const interaction = {
    guildId: "lightx",
    user: { id: "user-5" },
    async deferReply() {},
    async editReply(payload) { replies.push(payload); },
    async reply(payload) { replies.push(payload); }
  };

  await inventoryCommand.execute(interaction, { prisma });
  assert.match(panelText(replies[0]), /Library Card/);

  const emptyInteraction = {
    ...interaction,
    user: { id: "user-without-items" },
    async deferReply() {},
    async editReply(payload) { replies.push(payload); },
    async reply(payload) { replies.push(payload); }
  };
  await inventoryCommand.execute(emptyInteraction, { prisma });
  assert.match(panelText(replies[1]), /No collectibles yet/);
});


test("purchases are shared across servers and invalid purchase inputs are rejected", async () => {
  const prisma = createFakePrisma(500);
  const item = SHOP_ITEMS.find((entry) => !entry.hidden && entry.currency === "coins" && entry.price <= 500);
  const first = await purchaseCurrencyItem(prisma, "lightx", "same-user", item.id, item.price);
  const otherServer = await purchaseCurrencyItem(prisma, "test-server", "same-user", item.id, item.price);

  assert.equal(first.purchased, true);
  assert.equal(otherServer.purchased, false);
  assert.equal(otherServer.reason, "owned");
  assert.equal((await getCurrencyPurchases(prisma, "lightx", "same-user")).length, 1);
  assert.equal((await getCurrencyPurchases(prisma, "test-server", "same-user")).length, 1);

  const before = prisma.transactions.length;
  await assert.rejects(purchaseCurrencyItem(prisma, "lightx", "bad-price", item.id, 0), /positive integer/);
  await assert.rejects(purchaseCurrencyItem(prisma, "lightx", "bad-item", "Bad Item", item.price), /item ID/);
  await assert.rejects(
    purchaseCurrencyItem(prisma, "lightx", "bad-date", item.id, item.price, { now: new Date("invalid") }),
    /valid Date/
  );
  assert.equal(prisma.transactions.length, before);
});


test("buy autocomplete exposes the full catalog and filters beyond Discord's 25-choice cap", async () => {
  const { buyCommand } = await import("../src/bot/commands/buy.js");
  const allChoices = [];
  await buyCommand.autocomplete({
    options: { getFocused: () => "" },
    async respond(choices) { allChoices.push(...choices); }
  });
  const visibleItems = SHOP_ITEMS.filter((item) => !item.hidden);
  assert.equal(allChoices.length, Math.min(25, visibleItems.length));
  assert.ok(allChoices.every((choice) => visibleItems.some((item) => item.id === choice.value)));
  const remainingItems = visibleItems.filter((item) => !allChoices.some((choice) => choice.value === item.id));
  assert.ok(remainingItems.length <= Math.max(0, visibleItems.length - 25), "all catalog items beyond Discord’s 25-choice cap remain searchable");
  for (const item of remainingItems) {
    let exactMatches;
    await buyCommand.autocomplete({
      options: { getFocused: () => item.name },
      async respond(choices) { exactMatches = choices; }
    });
    assert.ok(exactMatches.some((choice) => choice.value === item.id), item.name + " remains discoverable by search");
  }
  assert.ok(allChoices.every((choice) => choice.name.length <= 100));

  let filteredChoices;
  await buyCommand.autocomplete({
    options: { getFocused: () => "gems" },
    async respond(choices) { filteredChoices = choices; }
  });
  assert.ok(filteredChoices.length > 0);
  assert.ok(filteredChoices.length <= 25);
  assert.ok(filteredChoices.every((choice) => visibleItems.find((item) => item.id === choice.value)?.currency === "gems"));
});


test("weekly featured items are stable within a week and rotate across weeks", () => {
  const monday = new Date("2026-11-09T12:00:00.000Z");
  const sameWeek = new Date("2026-11-12T12:00:00.000Z");
  const nextWeek = new Date("2026-11-16T12:00:00.000Z");
  assert.deepEqual(getWeeklyFeaturedItems(monday), getWeeklyFeaturedItems(sameWeek));
  assert.equal(getWeeklyFeaturedItems(monday).length, 3);
  assert.notDeepEqual(getWeeklyFeaturedItems(monday).map((item) => item.id), getWeeklyFeaturedItems(nextWeek).map((item) => item.id));
  assert.throws(() => getWeeklyFeaturedItems(new Date("invalid")), /valid date/);
});
