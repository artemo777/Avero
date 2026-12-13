import test from "node:test";
import assert from "node:assert/strict";
import { updateProfileCustomization } from "../src/db/member-repository.js";
import { renderProfileCard, renderAnimatedProfileCard, PROFILE_BANNERS } from "../averoui/profile-card.js";
import { downloadProfileBanner, renderProfilePayload } from "../src/bot/commands/profile.js";
import { SHOP_ITEMS } from "../src/bot/shop-catalog.js";
import { getCollectibleAssetId } from "../averoui/assets.js";
import { renderRegisteredAsset } from "../averoui/render-asset.js";

test("profile canvas customization persists the supported visual settings", async () => {
  let saved;
  const prisma = {
    $transaction: async (callback) => callback(prisma),
    currencyPurchase: { findUnique: async ({ where }) => ({ itemId: where.guildId_userId_itemId.itemId }) },
    memberProfile: { upsert: async (args) => { saved = args; return { ...args.create, ...args.update }; } }
  };
  const result = await updateProfileCustomization(prisma, "guild-1", "user-1", {
    profileAccentColor: 0x42d6c5,
    profileBanner: "aurora",
    profileBio: "A little about me",
    equippedAvatarDecorationId: "halo_ring",
    profileShowcaseBadgeIds: ["neon_badge", "vault_badge"]
  });
  assert.equal(result.updated, true);
  assert.equal(saved.update.profileAccentColor, 0x42d6c5);
  assert.equal(saved.update.profileBanner, "aurora");
  assert.equal(saved.update.profileBio, "A little about me");
  assert.equal(saved.update.equippedAvatarDecorationId, "halo_ring");
  assert.deepEqual(saved.update.profileShowcaseBadgeIds, ["neon_badge", "vault_badge"]);
});

test("profile customization requires ownership of avatar decorations and showcase badges", async () => {
  const prisma = {
    $transaction: async (callback) => callback(prisma),
    currencyPurchase: { findUnique: async () => null },
    memberProfile: { upsert: async () => { throw new Error("must not save"); } }
  };
  assert.deepEqual(
    await updateProfileCustomization(prisma, "guild-1", "user-1", { equippedAvatarDecorationId: "halo_ring" }),
    { updated: false, reason: "not_owned" }
  );
  assert.deepEqual(
    await updateProfileCustomization(prisma, "guild-1", "user-1", { profileShowcaseBadgeIds: ["neon_badge"] }),
    { updated: false, reason: "not_owned" }
  );
});

test("profile customization rejects unsupported colors, banners, and oversized bios", async () => {
  const prisma = { $transaction: async (callback) => callback(prisma), memberProfile: { upsert: async () => ({}) } };
  await assert.rejects(updateProfileCustomization(prisma, "g", "u", { profileAccentColor: 0x123456 }), /accent color/i);
  await assert.rejects(updateProfileCustomization(prisma, "g", "u", { profileBanner: "unknown" }), /banner/i);
  await assert.rejects(updateProfileCustomization(prisma, "g", "u", { profileBio: "x".repeat(121) }), /120 characters/i);
});

test("profile card renderer returns a PNG and exposes the supported banner presets", async () => {
  const png = await renderProfileCard({ username: "Avero Tester", banner: "aurora", badges: [{ name: "Glitch Gremlin", icon: "👾" }] });
  assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.ok(png.length > 1000);
  assert.ok(PROFILE_BANNERS.includes("midnight"));
  assert.ok(PROFILE_BANNERS.includes("amethyst"));
  assert.ok(PROFILE_BANNERS.includes("champagne"));
  assert.equal(PROFILE_BANNERS.length, 18);
});

test("animated profile cosmetics render valid looping GIF previews", async () => {
  for (const frame of ["aurora_frame", "prism_crown", "nebula_cape", "blueprint_frame", "ember_frame", "starlight_frame", "solar_flare_frame", "deepsea_frame", "circuit_pulse_frame", "rose_gold_frame", "halo_ring"]) {
    const gif = await renderAnimatedProfileCard({
      username: "Avero Preview",
      frame: frame === "halo_ring" ? null : frame,
      avatarDecoration: frame === "halo_ring" ? frame : null
    });
    assert.equal(gif.toString("ascii", 0, 6), "GIF89a", frame + " should render as an animated GIF");
    assert.ok(gif.length > 1500, frame + " preview should contain rendered frames");
  }
});

test("animated profile keeps both equipped frame and avatar decoration effects", async () => {
  const gif = await renderAnimatedProfileCard({
    username: "Avero Preview",
    frame: "solar_flare_frame",
    avatarDecoration: "orbit_spark"
  });
  assert.equal(gif.toString("ascii", 0, 6), "GIF89a");
  assert.ok(gif.length > 1500);
});

test("custom profile banner bytes and MIME type are persisted together", async () => {
  let saved;
  const bytes = Buffer.from("valid-test-image");
  const prisma = {
    $transaction: async (callback) => callback(prisma),
    memberProfile: {
      upsert: async (args) => { saved = args.update; return args.update; }
    }
  };
  const result = await updateProfileCustomization(prisma, "guild-1", "user-1", {
    profileBannerImage: bytes,
    profileBannerImageType: "image/webp"
  });
  assert.equal(result.updated, true);
  assert.deepEqual(saved.profileBannerImage, bytes);
  assert.equal(saved.profileBannerImageType, "image/webp");
});

test("custom profile banner can be cleared when switching back to a preset", async () => {
  let saved;
  const prisma = { $transaction: async (callback) => callback(prisma), memberProfile: { upsert: async (args) => { saved = args.update; return args.update; } } };
  await updateProfileCustomization(prisma, "guild-1", "user-1", {
    profileBanner: "aurora",
    profileBannerImage: null,
    profileBannerImageType: null
  });
  assert.equal(saved.profileBanner, "aurora");
  assert.equal(saved.profileBannerImage, null);
  assert.equal(saved.profileBannerImageType, null);
});

test("custom banner uploads reject non-Discord hosts and unsupported formats", async () => {
  await assert.rejects(downloadProfileBanner({
    url: "https://example.com/banner.png", contentType: "image/png", size: 1000
  }), /uploaded directly to Discord/i);
  await assert.rejects(downloadProfileBanner({
    url: "https://cdn.discordapp.com/attachments/1/2/banner.gif", contentType: "image/gif", size: 1000
  }), /PNG, JPEG, or WebP/i);
});

test("profile card renderer accepts a custom uploaded banner image", async () => {
  const source = await renderProfileCard({ username: "Banner source" });
  const card = await renderProfileCard({ username: "Custom banner", bannerImage: source });
  assert.equal(card.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.ok(card.length > 1000);
});


test("clearing the badge showcase also clears the legacy equipped badge field", async () => {
  let saved;
  const prisma = {
    $transaction: async (callback) => callback(prisma),
    currencyPurchase: { findUnique: async () => null },
    memberProfile: {
      upsert: async (args) => { saved = args; return { ...args.create, ...args.update }; }
    }
  };
  const result = await updateProfileCustomization(prisma, "guild-1", "user-1", { profileShowcaseBadgeIds: [] });
  assert.equal(result.updated, true);
  assert.deepEqual(saved.update.profileShowcaseBadgeIds, []);
  assert.equal(saved.update.equippedBadgeItemId, null);
});


test("profile rendering keeps a legacy equipped badge when the showcase array is empty", async () => {
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 0, gemBalance: 0, dailyStreak: 0 }) },
    currencyPurchase: { findMany: async () => [{ itemId: "neon_badge" }] },
    memberProfile: { findUnique: async () => ({ equippedBadgeItemId: "neon_badge", profileShowcaseBadgeIds: [] }) },
    currencyTransaction: { groupBy: async () => [] },
    memberTitle: { findMany: async () => [] }
  };
  const target = {
    id: "user-1",
    username: "Tester",
    globalName: "Tester",
    displayAvatarURL: () => null
  };
  const response = await renderProfilePayload(prisma, "guild-1", target, "user-1");
  const content = response.components[0].toJSON().components
    .filter((component) => component.type === 10)
    .map((component) => component.content).join("\\n");
  assert.match(content, /1\/5 badge icons shown/);
  assert.doesNotMatch(content, /Showcased badges.*Avero Enamel Pin/);
});


test("profile rendering serves an animated GIF when only an avatar decoration is equipped", async () => {
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 0, gemBalance: 0, dailyStreak: 0 }) },
    currencyPurchase: { findMany: async () => [{ itemId: "halo_ring" }] },
    memberProfile: { findUnique: async () => ({ equippedAvatarDecorationId: "halo_ring" }) },
    currencyTransaction: { groupBy: async () => [] },
    memberTitle: { findMany: async () => [] }
  };
  const target = {
    id: "user-1",
    username: "Tester",
    globalName: "Tester",
    displayAvatarURL: () => null
  };
  const response = await renderProfilePayload(prisma, "guild-1", target, "user-1");
  assert.equal(response.files[0].name, "profile-card.gif");
  assert.equal(response.files[0].attachment.toString("ascii", 0, 6), "GIF89a");
});


test("static profile frames remain PNGs and keep the member identity outside the card", async () => {
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 0, gemBalance: 0, dailyStreak: 0 }) },
    currencyPurchase: { findMany: async () => [{ itemId: "auric_sigil_frame" }] },
    memberProfile: { findUnique: async () => ({ equippedFrameItemId: "auric_sigil_frame" }) },
    currencyTransaction: { groupBy: async () => [] },
    memberTitle: { findMany: async () => [] }
  };
  const target = {
    id: "user-1",
    username: "Tester",
    globalName: "Tester",
    displayAvatarURL: () => null
  };
  const response = await renderProfilePayload(prisma, "guild-1", target, "user-1");
  assert.equal(response.files[0].name, "profile-card.png");
  assert.equal(response.files[0].attachment.toString("hex", 0, 8), "89504e470d0a1a0a");
  const header = response.components[0].toJSON().components
    .filter((component) => component.type === 10)
    .map((component) => component.content).join("\\n");
  assert.match(header, /<@user-1>/);
  assert.doesNotMatch(header, /Tester/);
});


test("profile style selector paginates all owned cosmetics within Discord's 25-option limit", async () => {
  const { SHOP_ITEMS } = await import("../src/bot/shop-catalog.js");
  const purchases = SHOP_ITEMS.filter((item) => item.effect === "profile_frame" || item.effect === "avatar_decoration")
    .map((item) => ({ itemId: item.id }));
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 0, gemBalance: 0, dailyStreak: 0 }) },
    currencyPurchase: { findMany: async () => purchases },
    memberProfile: { findUnique: async () => ({}) },
    currencyTransaction: { groupBy: async () => [] },
    memberTitle: { findMany: async () => [] }
  };
  const target = { id: "user-1", username: "Tester", globalName: "Tester", displayAvatarURL: () => null };
  const response = await renderProfilePayload(prisma, "guild-1", target);
  const rows = response.components[0].toJSON().components.filter((component) => component.type === 1);
  const styleMenu = rows.flatMap((row) => row.components).find((component) => component.custom_id === "avero|user-1|profile_style_select");
  assert.ok(styleMenu);
  assert.ok(styleMenu.options.length <= 25);
  assert.ok(styleMenu.options.some((option) => option.value === "page:1"));
});


test("the 25-badge collection has unique registered artwork that rasterizes to PNG", async () => {
  const badges = SHOP_ITEMS.filter((item) => item.category === "badges");
  assert.equal(badges.length, 25);
  assert.equal(new Set(badges.map((item) => item.id)).size, 25);
  const assetIds = badges.map((item) => getCollectibleAssetId(item.id));
  assert.equal(new Set(assetIds).size, 25);
  for (const assetId of assetIds) {
    const png = await renderRegisteredAsset(assetId, 64);
    assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a", assetId);
    assert.ok(png.length > 500, assetId + " should render as a real icon");
  }
});

test("profile badge showcase remains capped at five selected icons", async () => {
  const badgeIds = SHOP_ITEMS.filter((item) => item.category === "badges").slice(0, 6).map((item) => item.id);
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 123, gemBalance: 0, dailyStreak: 2 }) },
    currencyPurchase: { findMany: async () => badgeIds.map((itemId) => ({ itemId })) },
    memberProfile: { findUnique: async () => ({ profileShowcaseBadgeIds: badgeIds }) },
    currencyTransaction: { groupBy: async () => [] },
    memberTitle: { findMany: async () => [] }
  };
  const target = { id: "badge-user", username: "Badge Tester", globalName: "Badge Tester", displayAvatarURL: () => null };
  const response = await renderProfilePayload(prisma, "guild-1", target);
  assert.equal(response.files[0].name, "profile-card.png");
  assert.equal(response.files[0].attachment.toString("hex", 0, 8), "89504e470d0a1a0a");
  const content = response.components[0].toJSON().components.filter((component) => component.type === 10).map((component) => component.content).join("\\n");
  assert.match(content, /5\/5 badge icons shown/);
});


test("profile accent selector uses named hex presets instead of default color emoji", async () => {
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 0, gemBalance: 0, dailyStreak: 0 }) },
    currencyPurchase: { findMany: async () => [] },
    memberProfile: { findUnique: async () => ({}) },
    currencyTransaction: { groupBy: async () => [] },
    memberTitle: { findMany: async () => [] }
  };
  const target = { id: "accent-user", username: "Accent Tester", globalName: "Accent Tester", displayAvatarURL: () => null };
  const response = await renderProfilePayload(prisma, "guild-1", target);
  const rows = response.components[0].toJSON().components.filter((component) => component.type === 1);
  const accent = rows.flatMap((row) => row.components).find((component) => component.custom_id === "avero|accent-user|profile_accent_select");
  assert.ok(accent);
  assert.ok(accent.options.every((option) => !option.emoji));
  assert.ok(accent.options.every((option) => /#[0-9A-F]{6}/.test(option.label)));
});
