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

function countMessageComponents(node) {
  if (!node || typeof node !== "object") return 0;
  let count = 1;
  for (const child of node.components ?? []) count += countMessageComponents(child);
  for (const item of node.items ?? []) {
    for (const child of item.components ?? []) count += countMessageComponents(child);
  }
  for (const group of node.groups ?? []) {
    for (const child of group.components ?? []) count += countMessageComponents(child);
  }
  if (node.accessory) count += countMessageComponents(node.accessory);
  return count;
}

function collectMessageCustomIds(node, ids = []) {
  if (Array.isArray(node)) {
    for (const child of node) collectMessageCustomIds(child, ids);
    return ids;
  }
  if (!node || typeof node !== "object") return ids;
  if (typeof node.custom_id === "string") ids.push(node.custom_id);
  for (const child of node.components ?? []) collectMessageCustomIds(child, ids);
  for (const item of node.items ?? []) {
    for (const child of item.components ?? []) collectMessageCustomIds(child, ids);
  }
  for (const group of node.groups ?? []) {
    for (const child of group.components ?? []) collectMessageCustomIds(child, ids);
  }
  if (node.accessory) collectMessageCustomIds(node.accessory, ids);
  return ids;
}

function validateComponentsV2Message(components) {
  if (!Array.isArray(components) || components.length === 0) {
    throw new TypeError("A Components V2 message needs at least one component.");
  }
  const total = components.reduce((count, component) => count + countMessageComponents(component), 0);
  if (total > 40) throw new RangeError("A Components V2 message may contain no more than 40 components.");
  const ids = collectMessageCustomIds(components);
  if (new Set(ids).size !== ids.length) {
    throw new RangeError("A Components V2 message cannot contain duplicate custom IDs.");
  }
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.type === DISCORD_COMPONENT_TYPES.CONTAINER &&
        (!Array.isArray(node.components) || node.components.length > 10)) {
      throw new RangeError("A Components V2 container may contain no more than 10 direct child components.");
    }
    if (node.type === DISCORD_COMPONENT_TYPES.TEXT_DISPLAY &&
        (typeof node.content !== "string" || node.content.length > 4000)) {
      throw new RangeError("A Components V2 Text Display must contain no more than 4,000 characters.");
    }
    if (node.type === DISCORD_COMPONENT_TYPES.ACTION_ROW &&
        (!Array.isArray(node.components) || node.components.length < 1 || node.components.length > 5)) {
      throw new RangeError("A Components V2 Action Row must contain between 1 and 5 components.");
    }
    for (const child of node.components ?? []) visit(child);
    for (const item of node.items ?? []) for (const child of item.components ?? []) visit(child);
    for (const group of node.groups ?? []) for (const child of group.components ?? []) visit(child);
    if (node.accessory) visit(node.accessory);
  };
  for (const component of components) visit(component);
}

/**
 * Send a Components V2 interaction callback without builder serialization.
 * This keeps new Discord component types usable while discord.js builders
 * catch up with the API. Only use with validated API component payloads.
 */
export async function sendRawComponentsV2Reply(interaction, components, { ephemeral = false } = {}) {
  validateComponentsV2Message(components);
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
