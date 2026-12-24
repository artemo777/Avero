import test from "node:test";
import assert from "node:assert/strict";
import { TextDisplayBuilder } from "discord.js";
import {
  createCollapsible,
  createOverflowMenu,
  createOverflowMenuRow
} from "../averoui/index.js";

test("collapsible builder emits valid type-24 payloads and serializes builders", () => {
  const collapsible = createCollapsible({
    items: [{
      label: "Advanced details",
      description: "Optional information",
      expanded: true,
      components: [new TextDisplayBuilder().setContent("More detail here.")]
    }]
  });
  assert.deepEqual(collapsible, {
    type: 24,
    items: [{
      label: "Advanced details",
      description: "Optional information",
      expanded: true,
      components: [{ type: 10, content: "More detail here." }]
    }]
  });
});

test("collapsible builder enforces Discord item and child-component limits", () => {
  assert.throws(() => createCollapsible(), /between 1 and 10/);
  assert.throws(() => createCollapsible({ items: Array.from({ length: 11 }, (_, i) => ({
    label: "Item " + i,
    components: [{ type: 10, content: "Text" }]
  })) }), /between 1 and 10/);
  assert.throws(() => createCollapsible({ items: [{ label: "Empty", components: [] }] }), /at least one/);
  assert.throws(() => createCollapsible({ items: [{ label: "Bad child", components: [{ type: 25, groups: [] }] }] }), /not supported/);
  assert.throws(() => createCollapsible({ items: [{ label: "x".repeat(101), components: [{ type: 10, content: "Text" }] }] }), /100 characters/);
  assert.throws(() => createCollapsible({ items: [{ label: "Too many children", components: Array.from({ length: 41 }, () => ({ type: 10, content: "Text" })) }] }), /no more than 40/);
});

test("collapsible enforces the 40-component message limit across all items", () => {
  assert.throws(() => createCollapsible({
    items: [{
      label: "Too many total children",
      components: Array.from({ length: 40 }, () => ({ type: 10, content: "Text" }))
    }]
  }), /40 components total/);
});

test("overflow menus reject duplicate action IDs", () => {
  assert.throws(() => createOverflowMenu({
    groups: [
      { items: [{ label: "First", customId: "duplicate_action" }] },
      { items: [{ label: "Second", customId: "duplicate_action" }] }
    ]
  }), /duplicate custom IDs/);
});

test("overflow menu builder supports action and link items with grouped actions", () => {
  const menu = createOverflowMenu({
    groups: [
      {
        label: "Manage",
        items: [
          { label: "Open settings", customId: "settings_open" },
          { label: "Remove entry", customId: "entry_remove", style: "danger", description: "Removes this entry" }
        ]
      },
      { items: [{ label: "Documentation", style: "link", url: "https://example.com/docs" }] }
    ]
  });
  assert.equal(menu.type, 25);
  assert.equal(menu.groups[0].components[0].type, 26);
  assert.equal(menu.groups[0].components[0].style, 1);
  assert.equal(menu.groups[0].components[1].style, 2);
  assert.equal(menu.groups[1].components[0].style, 3);
  assert.equal(menu.groups[1].components[0].url, "https://example.com/docs");
  assert.equal("custom_id" in menu.groups[1].components[0], false);
});

test("overflow menus enforce action-row placement helper and component-embed link-only mode", () => {
  const menu = createOverflowMenu({
    linkOnly: true,
    groups: [{ items: [{ label: "Open docs", style: "link", url: "https://example.com" }] }]
  });
  const row = createOverflowMenuRow({ menus: [menu] });
  assert.equal(row.type, 1);
  assert.deepEqual(row.components, [menu]);
  assert.throws(() => createOverflowMenuRow({ menus: [{ type: 24 }] }), /only overflow menus/);
  assert.throws(() => createOverflowMenu({
    linkOnly: true,
    groups: [{ items: [{ label: "Run action", customId: "run_action" }] }]
  }), /must use link style/);
  assert.throws(() => createOverflowMenu({
    groups: [{ items: [{ label: "Bad URL", style: "link", url: "javascript:alert(1)" }] }]
  }), /HTTPS/);
  assert.throws(() => createOverflowMenu({
    groups: [{ items: [{ label: "Long URL", style: "link", url: "https://example.com/" + "a".repeat(500) }] }]
  }), /512 characters/);
});

test("overflow menu rows enforce the total component and custom ID limits", () => {
  const menu = (prefix) => createOverflowMenu({
    groups: [{ items: Array.from({ length: 8 }, (_, index) => ({
      label: "Item " + index,
      customId: prefix + "_" + index
    })) }]
  });
  assert.throws(() => createOverflowMenuRow({
    menus: Array.from({ length: 5 }, (_, index) => menu("menu" + index))
  }), /40 components total/);
  assert.throws(() => createOverflowMenuRow({
    menus: [menu("same"), menu("same")]
  }), /duplicate custom IDs/);
});

test("overflow menu builder enforces Discord group and item limits", () => {
  assert.throws(() => createOverflowMenu(), /between 1 and 8 groups/);
  assert.throws(() => createOverflowMenu({
    groups: [{ items: Array.from({ length: 9 }, (_, i) => ({ label: "Item " + i, customId: "item_" + i })) }]
  }), /no more than 8/);
  assert.throws(() => createOverflowMenu({
    groups: [{ items: [{ label: "Missing ID" }] }]
  }), /customId/);
  assert.throws(() => createOverflowMenu({
    groups: [{ items: [{ label: "x".repeat(81), customId: "bad_label" }] }]
  }), /80 characters/);
});
