import test from "node:test";
import assert from "node:assert/strict";
import { handleConfigModal } from "../src/bot/commands/config.js";

function reactionAddInteraction(role) {
  const guildId = "12345678901234567";
  return {
    customId: "avero-config-modal|reaction-add",
    guildId,
    memberPermissions: { has: () => true },
    guild: {
      id: guildId,
      roles: { fetch: async () => role }
    },
    fields: {
      getTextInputValue: (id) => id === "reactionRoleId" ? role.id : "🔥"
    },
    reply: async () => { throw new Error("Invalid roles must be rejected before saving."); }
  };
}

test("reaction perk modal rejects the @everyone role", async () => {
  const interaction = reactionAddInteraction({ id: "12345678901234567", managed: false, toString: () => "@everyone" });
  await assert.rejects(() => handleConfigModal(interaction, {}), /regular server role/);
});

test("reaction perk modal rejects managed integration roles", async () => {
  const interaction = reactionAddInteraction({ id: "22345678901234567", managed: true, toString: () => "@managed" });
  await assert.rejects(() => handleConfigModal(interaction, {}), /regular server role/);
});
