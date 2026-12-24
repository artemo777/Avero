import { safeHttpsUrl } from "./links.js";

const COMPONENT_TYPES = Object.freeze({
  ACTION_ROW: 1,
  SECTION: 9,
  TEXT_DISPLAY: 10,
  MEDIA_GALLERY: 12,
  FILE: 13,
  SEPARATOR: 14,
  COLLAPSIBLE: 24,
  OVERFLOW_MENU: 25,
  MENU_ACTION_ITEM: 26
});
const MENU_ACTION_STYLES = Object.freeze({ DEFAULT: 1, DANGER: 2, LINK: 3 });
const COLLAPSIBLE_CHILD_TYPES = new Set([
  COMPONENT_TYPES.ACTION_ROW,
  COMPONENT_TYPES.SECTION,
  COMPONENT_TYPES.TEXT_DISPLAY,
  COMPONENT_TYPES.MEDIA_GALLERY,
  COMPONENT_TYPES.FILE,
  COMPONENT_TYPES.SEPARATOR
]);

function toComponentJSON(component, label) {
  const value = typeof component?.toJSON === "function" ? component.toJSON() : component;
  if (!value || typeof value !== "object" || Array.isArray(value) || !Number.isInteger(value.type)) {
    throw new TypeError(label + " must be a Discord component object or builder.");
  }
  return value;
}

function validateLabel(value, label, maxLength) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
    throw new RangeError(label + " must be a non-empty string up to " + maxLength + " characters.");
  }
  return value;
}

function validateCustomId(value, label) {
  return validateLabel(value, label, 100);
}

function countComponentTree(node) {
  if (!node || typeof node !== "object") return 0;
  let count = 1;
  for (const child of node.components ?? []) count += countComponentTree(child);
  for (const item of node.items ?? []) {
    for (const child of item.components ?? []) count += countComponentTree(child);
  }
  for (const group of node.groups ?? []) {
    for (const child of group.components ?? []) count += countComponentTree(child);
  }
  if (node.accessory) count += countComponentTree(node.accessory);
  return count;
}

function collectCustomIds(node, ids = []) {
  if (Array.isArray(node)) {
    for (const child of node) collectCustomIds(child, ids);
    return ids;
  }
  if (!node || typeof node !== "object") return ids;
  if (typeof node.custom_id === "string") ids.push(node.custom_id);
  for (const child of node.components ?? []) collectCustomIds(child, ids);
  for (const item of node.items ?? []) {
    for (const child of item.components ?? []) collectCustomIds(child, ids);
  }
  for (const group of node.groups ?? []) {
    for (const child of group.components ?? []) collectCustomIds(child, ids);
  }
  if (node.accessory) collectCustomIds(node.accessory, ids);
  return ids;
}

function assertUniqueCustomIds(node, label) {
  const ids = collectCustomIds(node);
  if (new Set(ids).size !== ids.length) {
    throw new RangeError(label + " contains duplicate custom IDs.");
  }
}

function normalizeMenuItem(item, { linkOnly = false } = {}) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new TypeError("Each overflow menu item must be an object.");
  }
  const label = validateLabel(item.label, "Menu item label", 80);
  const description = item.description === undefined
    ? undefined
    : validateLabel(item.description, "Menu item description", 100);
  const emoji = item.emoji;
  if (emoji !== undefined && (!emoji || typeof emoji !== "object" || Array.isArray(emoji) ||
      (emoji.name !== undefined && typeof emoji.name !== "string") ||
      (emoji.id !== undefined && typeof emoji.id !== "string"))) {
    throw new TypeError("Menu item emoji must be a valid partial emoji object.");
  }
  if (item.disabled !== undefined && typeof item.disabled !== "boolean") {
    throw new TypeError("Menu item disabled must be a boolean.");
  }

  const style = item.style ?? (item.url ? "link" : "default");
  const result = { type: COMPONENT_TYPES.MENU_ACTION_ITEM, label };
  if (description !== undefined) result.description = description;
  if (emoji !== undefined) result.emoji = { ...emoji };
  if (item.disabled !== undefined) result.disabled = item.disabled;

  if (style === "link" || style === MENU_ACTION_STYLES.LINK) {
    result.style = MENU_ACTION_STYLES.LINK;
    result.url = safeHttpsUrl(item.url);
    if (result.url.length > 512) throw new RangeError("Menu item URL must be no more than 512 characters.");
    if (item.customId !== undefined || item.custom_id !== undefined) {
      throw new TypeError("Link menu items cannot have a custom ID.");
    }
  } else {
    if (linkOnly) {
      throw new TypeError("Component-embed overflow menu items must use link style.");
    }
    if (style !== "default" && style !== "danger" &&
        style !== MENU_ACTION_STYLES.DEFAULT && style !== MENU_ACTION_STYLES.DANGER) {
      throw new RangeError("Menu item style must be default, danger, or link.");
    }
    const customId = validateCustomId(item.customId ?? item.custom_id, "Menu item customId");
    if (item.url !== undefined) throw new TypeError("Non-link menu items cannot have a URL.");
    result.custom_id = customId;
    result.style = style === "danger" || style === MENU_ACTION_STYLES.DANGER
      ? MENU_ACTION_STYLES.DANGER
      : MENU_ACTION_STYLES.DEFAULT;
  }
  return result;
}

/**
 * Builds a Discord Components V2 collapsible from one to ten items.
 * Collapsing is client-side and does not emit an interaction.
 */
export function createCollapsible({ items } = {}) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 10) {
    throw new RangeError("A collapsible must contain between 1 and 10 items.");
  }
  const collapsible = {
    type: COMPONENT_TYPES.COLLAPSIBLE,
    items: items.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new TypeError("Collapsible item " + (index + 1) + " must be an object.");
      }
      const label = validateLabel(item.label, "Collapsible item label", 100);
      const description = item.description === undefined
        ? undefined
        : validateLabel(item.description, "Collapsible item description", 100);
      if (item.expanded !== undefined && typeof item.expanded !== "boolean") {
        throw new TypeError("Collapsible item expanded must be a boolean.");
      }
      if (!Array.isArray(item.components) || item.components.length === 0) {
        throw new RangeError("Collapsible item " + (index + 1) + " must contain at least one child component.");
      }
      if (item.components.length > 40) {
        throw new RangeError("A collapsible item can contain no more than 40 child components.");
      }
      const components = item.components.map((component, componentIndex) => {
        const value = toComponentJSON(component, "Collapsible child " + (componentIndex + 1));
        if (!COLLAPSIBLE_CHILD_TYPES.has(value.type)) {
          throw new RangeError("Component type " + value.type + " is not supported inside a collapsible.");
        }
        return value;
      });
      return {
        label,
        ...(description === undefined ? {} : { description }),
        ...(item.expanded === undefined ? {} : { expanded: item.expanded }),
        components
      };
    })
  };
  if (countComponentTree(collapsible) > 40) {
    throw new RangeError("A collapsible and all of its children may contain no more than 40 components total.");
  }
  assertUniqueCustomIds(collapsible, "Collapsible");
  return collapsible;
}

/**
 * Builds an Overflow Menu. Place it inside an Action Row or a Section accessory.
 * Set linkOnly for component-embed contexts, where action items must be links.
 */
export function createOverflowMenu({ groups, linkOnly = false } = {}) {
  if (!Array.isArray(groups) || groups.length < 1 || groups.length > 8) {
    throw new RangeError("An overflow menu must contain between 1 and 8 groups.");
  }
  if (typeof linkOnly !== "boolean") throw new TypeError("linkOnly must be a boolean.");
  let totalItems = 0;
  const normalizedGroups = groups.map((group, index) => {
    if (!group || typeof group !== "object" || Array.isArray(group)) {
      throw new TypeError("Overflow menu group " + (index + 1) + " must be an object.");
    }
    const label = group.label === undefined ? undefined : validateLabel(group.label, "Overflow menu group label", 80);
    if (!Array.isArray(group.items) || group.items.length < 1) {
      throw new RangeError("Overflow menu group " + (index + 1) + " must contain at least one item.");
    }
    totalItems += group.items.length;
    return {
      ...(label === undefined ? {} : { label }),
      components: group.items.map((item) => normalizeMenuItem(item, { linkOnly }))
    };
  });
  if (totalItems > 8) throw new RangeError("An overflow menu can contain no more than 8 menu action items in total.");
  const menu = { type: COMPONENT_TYPES.OVERFLOW_MENU, groups: normalizedGroups };
  assertUniqueCustomIds(menu, "Overflow menu");
  return menu;
}

/** Wraps one or more overflow menus in a valid Components V2 Action Row. */
export function createOverflowMenuRow({ menus } = {}) {
  if (!Array.isArray(menus) || menus.length < 1 || menus.length > 5) {
    throw new RangeError("An overflow menu row must contain between 1 and 5 menus.");
  }
  const row = {
    type: COMPONENT_TYPES.ACTION_ROW,
    components: menus.map((menu, index) => {
      const value = toComponentJSON(menu, "Overflow menu " + (index + 1));
      if (value.type !== COMPONENT_TYPES.OVERFLOW_MENU) {
        throw new TypeError("Overflow menu rows can contain only overflow menus.");
      }
      return value;
    })
  };
  if (countComponentTree(row) > 40) {
    throw new RangeError("An overflow menu row and its items may contain no more than 40 components total.");
  }
  assertUniqueCustomIds(row, "Overflow menu row");
  return row;
}
