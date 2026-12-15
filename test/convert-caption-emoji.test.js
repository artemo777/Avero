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
