import { Routes } from "discord.js";

export const DISCORD_COMPONENT_TYPES = Object.freeze({
  ACTION_ROW: 1,
  TEXT_DISPLAY: 10,
  CONTAINER: 17,
  COLLAPSIBLE: 24,
  OVERFLOW_MENU: 25,
  MENU_ACTION_ITEM: 26,
  COLOR_PICKER: 28,
  LABEL: 18
});

/**
 * Send a Components V2 interaction callback without builder serialization.
 * This keeps new Discord component types usable while discord.js builders
 * catch up with the API. Only use with validated API component payloads.
 */
export async function sendRawComponentsV2Reply(interaction, components, { ephemeral = false } = {}) {
  const flags = 1 << 15 | (ephemeral ? 1 << 6 : 0);
  return interaction.client.rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: { flags, components, allowed_mentions: { parse: [] } }
      }
    }
  );
}

/**
 * Open a modal containing a native Discord color picker.
 * Color Picker (28) must be nested inside a Label (18).
 */
export async function showRawColorPickerModal(interaction, { customId, title, label, description, color }) {
  const picker = {
    type: DISCORD_COMPONENT_TYPES.COLOR_PICKER,
    custom_id: "accent_color",
    required: true
  };
  if (Number.isInteger(color) && color >= 0 && color <= 0xffffff) picker.default = color;
  return interaction.client.rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 9,
        data: {
          custom_id: customId,
          title,
          components: [{
            type: DISCORD_COMPONENT_TYPES.LABEL,
            label,
            description,
            component: picker
          }]
        }
      }
    }
  );
}

export function readRawModalValue(interaction, customId) {
  const visit = (nodes) => {
    if (!Array.isArray(nodes)) return undefined;
    for (const node of nodes) {
      if ((node?.custom_id ?? node?.customId) === customId && Object.hasOwn(node, "value")) return node.value;
      const nested = visit(node?.components);
      if (nested !== undefined) return nested;
      const child = visit(node?.component ? [node.component] : []);
      if (child !== undefined) return child;
    }
    return undefined;
  };
  return visit(interaction.data?.components) ??
    visit(interaction.components) ??
    visit(interaction.fields?.fields ? [...interaction.fields.fields.values()] : []);
}
