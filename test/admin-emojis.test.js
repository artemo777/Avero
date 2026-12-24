import test from "node:test";
import assert from "node:assert/strict";
import { syncFlaticonEmojis, clearServerEmojis, isApplicationOwner } from "../src/bot/commands/admin.js";
import { FLATICON_ICONS } from "../averoui/flaticon-icons.js";
import { PROFILE_ACCENT_PRESETS } from "../averoui/profile-accent-emojis.js";

process.env.AVERO_FLATICON_EMOJI_UPLOAD_ENABLED = "true";

test("emoji sync uploads only missing icons with stable Avero names", async () => {
  const created = [];
  const existing = new Map([["avero_countdown_10", { id: "old", name: "avero_countdown_10", animated: true }]]);
  const guild = {
    emojis: {
      fetch: async () => existing,
      create: async (payload) => {
        assert.ok(payload.attachment.length <= 256 * 1024);
        const emoji = { id: String(created.length + 1), name: payload.name, animated: !payload.name.startsWith("avero_accent_") };
        created.push({ payload, emoji });
        existing.set(emoji.name, emoji);
        return emoji;
      }
    }
  };
  const result = await syncFlaticonEmojis(guild, async (name) => {
    assert.ok(FLATICON_ICONS[name]);
    return Buffer.from("gif");
  }, async (index) => {
    assert.ok(PROFILE_ACCENT_PRESETS[index]);
    return Buffer.from("png");
  });
  assert.equal(result.expected, 65 + PROFILE_ACCENT_PRESETS.length);
  assert.equal(result.existing, 1);
  assert.equal(result.created.length, 64 + PROFILE_ACCENT_PRESETS.length);
  assert.equal(result.remaining, 0);
  assert.equal(created[0].payload.name, "avero_gem_donation");
  assert.equal(created.at(-1).payload.name, "avero_accent_bronze");
  assert.equal(created.at(-1).emoji.animated, false);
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
  assert.equal(result.remaining, 65 + PROFILE_ACCENT_PRESETS.length);
  assert.match(result.failures[0].message, /Maximum number/);
});


test("emoji cleanup deletes only Avero-prefixed emojis", async () => {
  const deleted = [];
  const emojis = new Map([
    ["avero_coin", { name: "avero_coin", delete: async () => deleted.push("avero_coin") }],
    ["community_star", { name: "community_star", delete: async () => deleted.push("community_star") }],
    ["avero_accent_jade", { name: "avero_accent_jade", delete: async () => deleted.push("avero_accent_jade") }]
  ]);
  const result = await clearServerEmojis({ emojis: { fetch: async () => emojis } });
  assert.deepEqual(deleted, ["avero_coin", "avero_accent_jade"]);
  assert.equal(result.total, 2);
  assert.equal(result.deleted.length, 2);
  assert.equal(result.untouched, 1);
});


test("global economy owner guard recognizes only the application owner", async () => {
  assert.equal(await isApplicationOwner({
    client: { application: { owner: { id: "12345678901234567" } } },
    user: { id: "12345678901234567" }
  }), true);
  assert.equal(await isApplicationOwner({
    client: { application: { owner: { id: "12345678901234567" } } },
    user: { id: "22345678901234567" }
  }), false);
  assert.equal(await isApplicationOwner({
    client: { application: { owner: { ownerId: "12345678901234567" } } },
    user: { id: "12345678901234567" }
  }), true);
  assert.equal(await isApplicationOwner({
    client: { application: { owner: null, fetch: async () => null } },
    user: { id: "12345678901234567" }
  }), false);
});

 
test("Flaticon GIF uploads stay disabled by default while original accent emojis can sync", async () => {
  const previous = process.env.AVERO_FLATICON_EMOJI_UPLOAD_ENABLED;
  delete process.env.AVERO_FLATICON_EMOJI_UPLOAD_ENABLED;
  const existing = new Map();
  const created = [];
  const guild = { id: "72345678901234567", emojis: {
    fetch: async () => existing,
    create: async (payload) => {
      created.push(payload.name);
      const emoji = { id: String(created.length), name: payload.name, animated: false };
      existing.set(payload.name, emoji);
      return emoji;
    }
  }};
  try {
    const result = await syncFlaticonEmojis(guild, async () => {
      throw new Error("Flaticon loader must not run while uploads are disabled.");
    }, async () => Buffer.from("png"));
    assert.equal(result.expected, PROFILE_ACCENT_PRESETS.length);
    assert.equal(result.created.length, PROFILE_ACCENT_PRESETS.length);
    assert.ok(created.every((name) => name.startsWith("avero_accent_")));
  } finally {
    if (previous !== undefined) process.env.AVERO_FLATICON_EMOJI_UPLOAD_ENABLED = previous;
  }
});
