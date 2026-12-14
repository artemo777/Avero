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
      findUnique: async () => ({ balance })
    },
    memberProfile: {
      findUnique: async () => null
    },
    memberTitle: {
      records: new Map(),
      findUnique: async ({ where }) => {
        const key = where.guildId_userId_titleId.titleId;
        return prisma.memberTitle.records.get(key) ?? null;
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
  const found = [];
  const visit = (component) => {
    if (component.type === 2) found.push(component);
    for (const child of component.components ?? []) visit(child);
    if (component.accessory) visit(component.accessory);
  };
  for (const component of json.components) visit(component);
  return found;
}

test("inventory uses the compact Components V2 layout and exposes item details", async () => {
  const response = await renderInventory(fakePrisma(["archive_key", "library_card"]), "guild-1", "user-1");
  const json = panel(response);
  assert.match(allText(json), /Total Market Value/);
  assert.match(allText(json), /Page Market Value/);
  assert.match(allText(json), new RegExp("2/" + SHOP_ITEMS.filter((item) => !item.hidden).length));
  assert.equal(json.components.filter((component) => component.type === 14).length, 2);
  const itemButtons = buttons(json).filter((entry) => entry.custom_id.startsWith("avero|user-1|item|"));
  assert.equal(itemButtons.length, 2);
  assert.ok(itemButtons.some((entry) => entry.custom_id.includes("archive_key:0")));
  const ids = buttons(json).map((entry) => entry.custom_id);
  assert.equal(new Set(ids).size, ids.length, "inventory must never send duplicate component custom IDs");
});

test("inventory paginates at five items and shows compact navigation", async () => {
  const response = await renderInventory(fakePrisma([
    "archive_key", "library_card", "field_notebook", "moonlit_token", "prism_crown", "pixel_cape"
  ]), "guild-1", "user-1");
  const json = panel(response);
  assert.equal(buttons(json).filter((entry) => entry.custom_id.startsWith("avero|user-1|item|")).length, 5);
  assert.match(allText(json), /PAGE 1 OF 2/);
  assert.ok(buttons(json).some((entry) => entry.custom_id === "avero|user-1|collection_next|1"));
  assert.ok(buttons(json).some((entry) => entry.custom_id === "avero|user-1|collection_first|0"));
  const ids = buttons(json).map((entry) => entry.custom_id);
  assert.equal(new Set(ids).size, ids.length, "inventory must never send duplicate component custom IDs");

  const laterPage = panel(await renderInventory(fakePrisma([
    "archive_key", "library_card", "field_notebook", "moonlit_token", "prism_crown", "pixel_cape"
  ]), "guild-1", "user-1", 1));
  assert.match(allText(laterPage), /PAGE 2 OF 2/);
  const laterIds = buttons(laterPage).map((entry) => entry.custom_id);
  assert.equal(laterIds.filter((id) => id.startsWith("avero|user-1|item|")).length, 1);
  assert.equal(new Set(laterIds).size, laterIds.length, "later inventory pages must never send duplicate component custom IDs");
});

test("item detail shows owned state and does not offer a second purchase", async () => {
  const response = await renderItemDetails(fakePrisma(["neon_badge"]), "guild-1", "user-1", "neon_badge", 0);
  const json = panel(response);
  assert.match(allText(json), /Legacy collectible archived/);
  assert.doesNotMatch(allText(json), /In your collection/);
  assert.equal(json.components.some((component) => component.type === 12), false);
  assert.equal(response.files?.length ?? 0, 0, "retired badges do not include active previews");
  assert.ok(!buttons(json).some((entry) => entry.custom_id === "avero|user-1|buy|neon_badge"));
});

test("avatar decoration details show equipped state and offer removal", async () => {
  const prisma = fakePrisma(["halo_ring"]);
  prisma.memberProfile.findUnique = async () => ({ equippedAvatarDecorationId: "halo_ring" });
  const json = panel(await renderItemDetails(prisma, "guild-1", "user-1", "halo_ring", 0));
  assert.match(allText(json), /Equipped avatar decoration/);
  assert.ok(buttons(json).some((entry) => entry.custom_id === "avero|user-1|unequip_avatar_decoration|halo_ring"));
});

test("unowned item details ignore stale equipped profile references", async () => {
  const cases = [
    { itemId: "neon_badge", profile: { equippedBadgeItemId: "neon_badge", profileShowcaseBadgeIds: ["neon_badge"] }, label: /Equipped badge/ },
    { itemId: "moonlit_token", profile: { equippedFrameItemId: "moonlit_token" }, label: /Equipped profile frame/ },
    { itemId: "halo_ring", profile: { equippedAvatarDecorationId: "halo_ring" }, label: /Equipped avatar decoration/ }
  ];
  for (const entry of cases) {
    const prisma = fakePrisma([]);
    prisma.memberProfile.findUnique = async () => entry.profile;
    const json = panel(await renderItemDetails(prisma, "guild-1", "user-1", entry.itemId, 0));
    if (entry.itemId === "neon_badge") assert.match(allText(json), /Legacy collectible archived/);
    else assert.match(allText(json), /Not collected yet/);
    assert.doesNotMatch(allText(json), entry.label);
    assert.equal(buttons(json).some((button) => button.custom_id.startsWith("avero|user-1|buy|" + entry.itemId + ":")), entry.itemId !== "neon_badge");
  }
});
