import assert from "node:assert/strict";
import test from "node:test";
import { tokenizeCaption } from "../src/bot/commands/convert.js";

test("tokenizes Unicode emoji sequences as separate artwork, including joined emoji and flags", () => {
  const tokens = tokenizeCaption("Hello 😀 👩‍💻 🇸🇪");
  const emojis = tokens.filter((token) => token.type === "emoji");
  assert.equal(emojis.length, 3);
  assert.ok(emojis.every((token) => token.url.startsWith("https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/")));
  assert.ok(emojis.some((token) => token.key === "unicode:1f469-200d-1f4bb"));
  assert.ok(emojis.some((token) => token.key === "unicode:1f1f8-1f1ea"));
});

test("resolves Discord custom emoji IDs to their original CDN artwork", () => {
  const tokens = tokenizeCaption("Nice <:party_blob:12345678901234567> <a:dance:22345678901234567>");
  const emojis = tokens.filter((token) => token.type === "emoji");
  assert.equal(emojis.length, 2);
  assert.equal(emojis[0].url, "https://cdn.discordapp.com/emojis/12345678901234567.png?size=128&quality=lossless");
  assert.equal(emojis[1].url, "https://cdn.discordapp.com/emojis/22345678901234567.png?size=128&quality=lossless");
});

import { buildCaptionGifFilter } from "../src/bot/commands/convert.js";

test("animated GIF caption filter pads at the top and keeps the static caption over every frame", () => {
  const filter = buildCaptionGifFilter({ width: 800, fps: 12, colors: 96 }, 1600, 100);
  assert.match(filter, /pad=800:ih\+50:0:50:color=white/);
  assert.match(filter, /overlay=0:0:eof_action=repeat:shortest=0/);
  assert.match(filter, /paletteuse/);
});

import { getGifDimensions } from "../src/bot/commands/convert.js";

test("reads dimensions from GIF headers without decoding the animated image in Canvas", () => {
  const gif = Buffer.from("47494638396180004000", "hex");
  assert.deepEqual(getGifDimensions(gif), { width: 128, height: 64 });
});

test("rejects non-GIF and truncated GIF headers when sniffing animation dimensions", () => {
  assert.equal(getGifDimensions(Buffer.from("89504e470d0a1a0a", "hex")), null);
  assert.equal(getGifDimensions(Buffer.from("474946383961", "hex")), null);
});


import { buildCaptionGifInputArgs } from "../src/bot/commands/convert.js";

test("caption processing reads one source GIF cycle while output remains looping", () => {
  assert.deepEqual(buildCaptionGifInputArgs("/tmp/source.gif"), ["-ignore_loop", "1", "-i", "/tmp/source.gif"]);
});

import { getCaptionBarMetrics } from "../src/bot/commands/convert.js";

test("caption bar uses larger, more readable text and a taller white box", () => {
  const oldFont = Math.max(18, Math.min(44, Math.round(800 / 22)));
  const oldHeight = Math.max(90, oldFont * 2.8);
  const metrics = getCaptionBarMetrics(800);
  assert.ok(metrics.fontSize > oldFont);
  assert.ok(metrics.boxHeight > oldHeight);
  assert.equal(metrics.boxHeight, Math.max(120, Math.round(metrics.fontSize * 3.2)));
});
