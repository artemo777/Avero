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

test("raw Components V2 replies reject messages over 40 components", async () => {
  const interaction = fakeInteraction();
  await assert.rejects(() => sendRawComponentsV2Reply(interaction, [{
    type: 17,
    components: Array.from({ length: 40 }, () => ({ type: 10, content: "Text" }))
  }]), /no more than 40 components/);
  assert.equal(interaction.calls.length, 0);
});

test("raw Components V2 replies reject duplicate custom IDs in nested menus", async () => {
  const interaction = fakeInteraction();
  await assert.rejects(() => sendRawComponentsV2Reply(interaction, [{
    type: 17,
    components: [{
      type: 1,
      components: [{
        type: 25,
        groups: [{
          components: [
            { type: 26, label: "One", custom_id: "duplicate", style: 1 },
            { type: 26, label: "Two", custom_id: "duplicate", style: 1 }
          ]
        }]
      }]
    }]
  }]), /duplicate custom IDs/);
  assert.equal(interaction.calls.length, 0);
});

test("raw Components V2 replies enforce container, text display and action row limits", async () => {
  const interaction = fakeInteraction();
  await assert.rejects(() => sendRawComponentsV2Reply(interaction, [{
    type: 17,
    components: Array.from({ length: 11 }, () => ({ type: 10, content: "Text" }))
  }]), /10 direct child components/);
  await assert.rejects(() => sendRawComponentsV2Reply(interaction, [{
    type: 10,
    content: "x".repeat(4001)
  }]), /4,000 characters/);
  await assert.rejects(() => sendRawComponentsV2Reply(interaction, [{
    type: 1,
    components: Array.from({ length: 6 }, (_, index) => ({
      type: 2, label: "Button " + index, custom_id: "button_" + index, style: 1
    }))
  }]), /between 1 and 5 components/);
  assert.equal(interaction.calls.length, 0);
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
