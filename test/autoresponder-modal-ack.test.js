import test from "node:test";
import assert from "node:assert/strict";
import { isAutoresponderPanelModalAction } from "../src/bot/autoresponder/panel.js";

test("autoresponder modal actions bypass component acknowledgement", () => {
  assert.equal(isAutoresponderPanelModalAction("milestone-add"), true);
  assert.equal(isAutoresponderPanelModalAction("advanced-edit"), true);
  assert.equal(isAutoresponderPanelModalAction("filter-open", "allowedChannelIds"), true);
  assert.equal(isAutoresponderPanelModalAction("filter-open", "ignoredChannelIds"), true);
  assert.equal(isAutoresponderPanelModalAction("filter-open", "allowedRoleIds"), false);
  assert.equal(isAutoresponderPanelModalAction("filter-open", "ignoredRoleIds"), false);
  assert.equal(isAutoresponderPanelModalAction("filter-clear", "allowedChannelIds"), false);
  assert.equal(isAutoresponderPanelModalAction("refresh"), false);
});
