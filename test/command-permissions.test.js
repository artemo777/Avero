import assert from "node:assert/strict";
import test from "node:test";
import { isAveroCommandAllowed, AVERO_PERMISSION_COMMANDS, handleCommandPermissionsButton } from "../src/bot/command-permissions.js";
import { commands } from "../src/bot/commands/index.js";

function member(roleIds = [], administrator = false) {
  return {
    id: "12345678901234567",
    roles: { cache: new Map(roleIds.map((id) => [id, { id }])) },
    permissions: { has: (permission) => administrator && permission === "Administrator" }
  };
}

test("keeps all commands open until a role permission rule is configured", () => {
  assert.equal(isAveroCommandAllowed({ commandRolePermissions: [] }, member(), "balance"), true);
});

test("allows only selected commands for a configured role", () => {
  const settings = { commandRolePermissions: [{ roleId: "22345678901234567", commands: ["balance", "daily"] }] };
  assert.equal(isAveroCommandAllowed(settings, member(["22345678901234567"]), "balance"), true);
  assert.equal(isAveroCommandAllowed(settings, member(["22345678901234567"]), "autoresponder"), false);
  assert.equal(isAveroCommandAllowed(settings, member(["32345678901234567"]), "balance"), false);
});

test("combines permissions from multiple configured roles", () => {
  const settings = { commandRolePermissions: [
    { roleId: "22345678901234567", commands: ["balance"] },
    { roleId: "32345678901234567", commands: ["daily"] }
  ] };
  assert.equal(isAveroCommandAllowed(settings, member(["22345678901234567", "32345678901234567"]), "daily"), true);
});

test("server administrators retain access and select-all catalog includes convert", () => {
  const settings = { commandRolePermissions: [{ roleId: "22345678901234567", commands: [] }] };
  assert.equal(isAveroCommandAllowed(settings, member([], true), "admin"), true);
  assert.ok(AVERO_PERMISSION_COMMANDS.includes("convert"));
  assert.equal(new Set(AVERO_PERMISSION_COMMANDS).size, AVERO_PERMISSION_COMMANDS.length);
});

test("permission selector catalog covers every registered slash command", () => {
  assert.deepEqual(
    [...AVERO_PERMISSION_COMMANDS].sort(),
    commands.map((command) => command.data.name).sort()
  );
});

test("role picker starts as a Components V2 panel before its selection is edited", async () => {
  let payload;
  const handled = await handleCommandPermissionsButton({
    customId: "avero-config|permissions-open",
    guildId: "12345678901234567",
    memberPermissions: { has: (permission) => permission === "Administrator" },
    reply: async (value) => { payload = value; }
  }, {});
  assert.equal(handled, true);
  assert.ok((payload.flags & 32768) !== 0);
  const panel = payload.components[0].toJSON();
  assert.equal(panel.type, 17);
  const rows = panel.components.filter((component) => component.type === 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].components[0].custom_id, "avero-config-select|permissions-role");
});


test("stale role selections return a Components V2 notice instead of legacy fields", async () => {
  let payload;
  const handled = await handleCommandPermissionsButton({
    customId: "avero-config|permissions-remove|22345678901234567",
    guildId: "12345678901234567",
    deferred: true,
    memberPermissions: { has: (permission) => permission === "Administrator" },
    guild: { roles: { fetch: async () => null } },
    editReply: async (value) => { payload = value; }
  }, {});

  assert.equal(handled, true);
  assert.ok((payload.flags & 32768) !== 0);
  assert.equal(Object.hasOwn(payload, "content"), false);
  assert.equal(Object.hasOwn(payload, "embeds"), false);
  assert.equal(payload.components?.[0]?.toJSON?.().type, 17);
});
