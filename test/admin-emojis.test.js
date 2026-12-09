import test from "node:test";
import assert from "node:assert/strict";
import { syncFlaticonEmojis } from "../src/bot/commands/admin.js";
import { FLATICON_ICONS } from "../averoui/flaticon-icons.js";

test("emoji sync uploads only missing icons with stable Avero names", async () => {
  const created = [];
  const existing = new Map([["avero_countdown_10", { id: "old", name: "avero_countdown_10", animated: true }]]);
  const guild = {
    emojis: {
      fetch: async () => existing,
      create: async (payload) => {
        assert.ok(payload.attachment.length <= 256 * 1024);
        const emoji = { id: String(created.length + 1), name: payload.name, animated: true };
        created.push({ payload, emoji });
        existing.set(emoji.name, emoji);
        return emoji;
      }
    }
  };
  const result = await syncFlaticonEmojis(guild, async (name) => {
    assert.ok(FLATICON_ICONS[name]);
    return Buffer.from("gif");
  });
  assert.equal(result.expected, 65);
  assert.equal(result.existing, 1);
  assert.equal(result.created.length, 64);
  assert.equal(result.remaining, 0);
  assert.equal(created[0].payload.name, "avero_gem_donation");
});

test("emoji sync stops safely when Discord rejects an upload", async () => {
  const guild = {
    emojis: {
      fetch: async () => new Map(),
      create: async () => { throw new Error("Maximum number of animated emojis reached"); }
    }
  };
  const result = await syncFlaticonEmojis(guild, async () => Buffer.from("gif"));
  assert.equal(result.created.length, 0);
  assert.equal(result.remaining, 65);
  assert.match(result.failures[0].message, /Maximum number/);
});
