import test from "node:test";
import assert from "node:assert/strict";
import {
  DISCORD_COMPONENT_TYPES,
  sendRawComponentsV2Reply,
  showRawColorPickerModal,
  readRawModalValue
} from "../src/bot/discord-new-components.js";

function fakeInteraction() {
  const calls = [];
  return {
    id: "123",
    token: "interaction-token",
    client: { rest: { post: async (route, options) => { calls.push({ route, options }); return { ok: true }; } } },
    calls
  };
}

test("raw Components V2 replies set the required message flag", async () => {
  const interaction = fakeInteraction();
  await sendRawComponentsV2Reply(interaction, [{ type: DISCORD_COMPONENT_TYPES.CONTAINER, components: [] }]);
  assert.equal(interaction.calls.length, 1);
  assert.equal(interaction.calls[0].options.body.type, 4);
  assert.equal(interaction.calls[0].options.body.data.flags, 1 << 15);
  assert.equal(interaction.calls[0].options.body.data.components[0].type, 17);
});

test("raw color picker modal nests component 28 inside Label 18", async () => {
  const interaction = fakeInteraction();
  await showRawColorPickerModal(interaction, {
    customId: "avero-profile-accent|123",
    title: "Choose accent",
    label: "Profile accent",
    description: "Choose a solid RGB color.",
    color: 0x8b7cff
  });
  const modal = interaction.calls[0].options.body.data;
  assert.equal(interaction.calls[0].options.body.type, 9);
  assert.equal(modal.components[0].type, 18);
  assert.equal(modal.components[0].component.type, 28);
  assert.equal(modal.components[0].component.default, 0x8b7cff);
});

test("native modal values are read through nested labels", () => {
  const interaction = {
    components: [{
      type: 18,
      component: { type: 28, custom_id: "accent_color", value: 0x123456 }
    }]
  };
  assert.equal(readRawModalValue(interaction, "accent_color"), 0x123456);
});
