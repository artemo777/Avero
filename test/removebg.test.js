import assert from "node:assert/strict";
import test from "node:test";
import { buildSessionOptions, buildInputTensor, normalizeMask } from "../src/bot/commands/removebg.js";

test("background removal uses sequential single-thread CPU inference", () => {
  assert.deepEqual(buildSessionOptions(), {
    executionProviders: ["cpu"], graphOptimizationLevel: "basic",
    executionMode: "sequential", intraOpNumThreads: 1, interOpNumThreads: 1
  });
});

test("U2NetP receives normalized RGB in a 320x320 tensor", () => {
  const data = new Uint8ClampedArray(320 * 320 * 4);
  data[0] = 255; data[1] = 128; data[2] = 0;
  const tensor = buildInputTensor(data);
  assert.deepEqual(tensor.dims, [1, 3, 320, 320]);
  assert.ok(Math.abs(tensor.data[0] - ((1 - 0.485) / 0.229)) < 1e-5);
});

test("foreground mask is normalized to an 8-bit alpha channel", () => {
  assert.deepEqual([...normalizeMask(new Float32Array([0.2,0.4,0.6]))], [0,128,255]);
});
