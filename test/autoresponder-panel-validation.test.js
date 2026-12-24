import assert from "node:assert/strict";
import test from "node:test";
import {
  parseMessageMilestoneThreshold, ruleModal
} from "../src/bot/autoresponder/panel.js";

test("accepts plain and comma-formatted message milestone thresholds", () => {
  assert.equal(parseMessageMilestoneThreshold("5000"), 5000);
  assert.equal(parseMessageMilestoneThreshold("5,000"), 5000);
  assert.equal(parseMessageMilestoneThreshold("100000"), 100000);
  assert.equal(parseMessageMilestoneThreshold("100,000"), 100000);
  assert.equal(parseMessageMilestoneThreshold(" 25,000 "), 25000);
});

test("rejects malformed, out-of-range, and non-step milestone thresholds", () => {
  for (const value of ["", "5,00", "5.000", "abc", "4999", "7,500", "105,000"]) {
    assert.throws(() => parseMessageMilestoneThreshold(value), RangeError, value);
  }
});

test("all rule modal label descriptions respect Discord's 100-character limit", () => {
  const modal = ruleModal("new", "contains", "text");
  assert.ok(modal.components.length > 0);
  for (const component of modal.components) {
    assert.equal(component.type, 18);
    assert.ok(component.description.length >= 1);
    assert.ok(component.description.length <= 100, component.description);
  }
});
