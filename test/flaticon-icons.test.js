import test from "node:test";
import assert from "node:assert/strict";
import { FLATICON_ICONS, getFlaticonIcon } from "../averoui/flaticon-icons.js";

test("Flaticon registry contains all 65 supplied GIFs with unique numeric source IDs", () => {
  const entries = Object.entries(FLATICON_ICONS);
  assert.equal(entries.length, 65);
  const ids = entries.map(([, icon]) => icon.sourceId);
  assert.equal(new Set(ids).size, ids.length);
  for (const [name, icon] of entries) {
    assert.match(name, /^[a-z0-9-]+$/);
    assert.match(icon.sourceId, /^[0-9]+$/);
    assert.equal(icon.filename, name + ".gif");
    assert.equal(getFlaticonIcon(name), icon);
  }
  assert.equal(getFlaticonIcon("not-a-real-icon"), null);
});
