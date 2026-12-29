import test from "node:test";
import assert from "node:assert/strict";
import { checkPatternChoice, createPatternSequence, PATTERN_SYMBOLS, renderPatternCard } from "../src/bot/pattern-forge.js";

test("Pattern Forge creates bounded deterministic symbol sequences", () => {
  assert.deepEqual(createPatternSequence(4, () => 0.6), [2, 2, 2, 2]);
  assert.equal(createPatternSequence(3, () => 0).length, 3);
  assert.throws(() => createPatternSequence(1), RangeError);
  assert.throws(() => createPatternSequence(33), RangeError);
});

test("Pattern Forge validates the missing final symbol", () => {
  assert.equal(checkPatternChoice([0, 1, 2], 2), true);
  assert.equal(checkPatternChoice([0, 1, 2], 1), false);
  assert.equal(checkPatternChoice([0, 1], 4), false);
  assert.equal(checkPatternChoice([0], 0), false);
  assert.equal(checkPatternChoice(["0", 1], 1), false);
  assert.equal(PATTERN_SYMBOLS.length, 4);
});

test("Pattern Forge renders a PNG card for the visible sequence", () => {
  const png = renderPatternCard([0, 1, 2], 1);
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
  assert.ok(png.length > 1000);
  assert.throws(() => renderPatternCard([], 1), RangeError);
});
