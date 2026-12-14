import test from "node:test";
import assert from "node:assert/strict";
import { renderRegisteredAsset } from "../averoui/render-asset.js";
import { PROFILE_ACCENT_PRESETS, renderProfileAccentEmoji } from "../averoui/profile-accent-emojis.js";
import { renderAchievementBadgeIcon } from "../averoui/achievement-badge-emojis.js";
import { createEmbed } from "../averoui/embeds.js";

test("registered SVG artwork rasterizes to a PNG Discord can attach", async () => {
  const png = await renderRegisteredAsset("brand-mark-svg", 96);
  assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.ok(png.length > 100);
});

test("asset renderer validates output dimensions and registered IDs", async () => {
  await assert.rejects(renderRegisteredAsset("brand-mark-svg", 8), /from 16 to 2048/);
  await assert.rejects(renderRegisteredAsset("not-registered"), /does not refer to a registered local file/);
});

test("embeds accept local attachment thumbnail URLs only", () => {
  assert.equal(createEmbed({ title: "Profile", thumbnail: "attachment://avero-brand.png" }).thumbnail.url, "attachment://avero-brand.png");
  assert.throws(() => createEmbed({ title: "Profile", thumbnail: "https://example.com/icon.png" }), /local attachment/);
});

test("all custom profile accent emoji presets render as transparent PNGs", async () => {
  assert.equal(PROFILE_ACCENT_PRESETS.length, 24);
  for (let index = 0; index < PROFILE_ACCENT_PRESETS.length; index += 1) {
    const png = await renderProfileAccentEmoji(index, 64);
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.ok(png.length < 256000);
  }
});

test("all 25 achievement badge designs render as individual PNG icons", async () => {
  const unique = new Set();
  for (let index = 0; index < 25; index += 1) {
    const png = await renderAchievementBadgeIcon(index, 64);
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.ok(png.length < 256000);
    unique.add(png.toString("base64"));
  }
  assert.equal(unique.size, 25);
});
