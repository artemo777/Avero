import test from "node:test";
import assert from "node:assert/strict";
import { isButtonLikeInteraction } from "../src/bot/component-interactions.js";

test("button-like interaction guard accepts Discord buttons", () => {
  assert.equal(isButtonLikeInteraction({ isButton: () => true, componentType: 2 }), true);
});

test("button-like interaction guard accepts overflow menu action items", () => {
  assert.equal(isButtonLikeInteraction({ isButton: () => false, componentType: 26 }), true);
});

test("button-like interaction guard rejects unrelated components and missing values", () => {
  assert.equal(isButtonLikeInteraction({ isButton: () => false, componentType: 3 }), false);
  assert.equal(isButtonLikeInteraction(null), false);
  assert.equal(isButtonLikeInteraction({}), false);
});
