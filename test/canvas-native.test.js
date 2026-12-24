import test from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";

test("native Canvas renderer loads and creates a small canvas", () => {
  const canvas = createCanvas(2, 2);
  assert.equal(canvas.width, 2);
  assert.equal(canvas.height, 2);
  const context = canvas.getContext("2d");
  context.fillRect(0, 0, 1, 1);
  assert.ok(canvas.toBuffer("image/png").length > 0);
});
