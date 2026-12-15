import assert from "node:assert/strict";
import test from "node:test";
import { isAveroCommandAllowed, AVERO_PERMISSION_COMMANDS } from "../src/bot/command-permissions.js";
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
