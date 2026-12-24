import test from "node:test";
import assert from "node:assert/strict";
import { showProfileBioModal } from "../src/bot/commands/profile.js";
import { handleReputationComponent } from "../src/bot/commands/reputation.js";
import { ruleModal } from "../src/bot/autoresponder/panel.js";

test("profile bio modal uses a Label-wrapped text input", async () => {
  let modal;
  await showProfileBioModal({
    user: { id: "12345678901234567" },
    showModal: async (value) => { modal = value; return true; }
  });
  const payload = modal.toJSON();
  assert.equal(payload.components.length, 1);
  assert.equal(payload.components[0].type, 18);
  assert.equal(payload.components[0].component.custom_id, "bio");
});

test("negative reputation modal uses a Label-wrapped text input", async () => {
  let modal;
  await handleReputationComponent({
    customId: "avero-rep|negative|12345678901234567",
    showModal: async (value) => { modal = value; return true; }
  }, {});
  const payload = modal.toJSON();
  assert.equal(payload.components.length, 1);
  assert.equal(payload.components[0].type, 18);
  assert.equal(payload.components[0].component.custom_id, "reason");
});

test("autoresponder response modal uses Label components for every field", () => {
  const payload = ruleModal("rule-123", "contains", "text");
  assert.ok(payload.components.length >= 3);
  assert.ok(payload.components.every((component) => component.type === 18));
});
