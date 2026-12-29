import test from "node:test";
import assert from "node:assert/strict";
import { buildFrameExtractionArgs, buildLocalWorkerEnv } from "./removebg.js";

test("removebg samples no more than four low-resolution frames at one fps", () => {
  const args = buildFrameExtractionArgs("/tmp/in.mp4", "/tmp/frame-%03d.jpg");
  assert.ok(args.includes("fps=1,scale=640:640:force_original_aspect_ratio=decrease:flags=lanczos"));
  assert.equal(args[args.indexOf("-frames:v") + 1], "4");
  assert.equal(args[args.indexOf("-threads") + 1], "1");
});

test("removebg worker is pinned to one CPU thread and a per-job model directory", () => {
  const env = buildLocalWorkerEnv({ EXISTING: "yes" }, "/tmp/job-model");
  assert.equal(env.REMBG_HOME, "/tmp/job-model");
  assert.equal(env.OMP_NUM_THREADS, "1");
  assert.equal(env.OPENBLAS_NUM_THREADS, "1");
  assert.equal(env.MKL_NUM_THREADS, "1");
  assert.equal(env.PYTHONDONTWRITEBYTECODE, "1");
  assert.equal(env.EXISTING, "yes");
});
