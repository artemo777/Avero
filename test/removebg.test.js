import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFrameExtractionArgs,
  buildGeminiRemoveBackgroundPrompt,
  parseGeminiImageResponse
} from "../src/bot/commands/removebg.js";

test("Gemini remove-background request asks for a real transparent PNG without redrawing the subject", () => {
  const prompt = buildGeminiRemoveBackgroundPrompt();
  assert.match(prompt, /transparent alpha background/);
  assert.match(prompt, /Do not redraw/);
});

test("extracts Gemini inline PNG output", () => {
  const result = parseGeminiImageResponse({
    candidates: [{ content: { parts: [
      { text: "Done." },
      { inlineData: { mimeType: "image/png", data: Buffer.from("png-data").toString("base64") } }
    ] } }]
  });
  assert.equal(result.mimeType, "image/png");
  assert.deepEqual(result.buffer, Buffer.from("png-data"));
});

test("reports a useful error when Gemini returns no image", () => {
  assert.throws(() => parseGeminiImageResponse({
    candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [] } }]
  }), /Gemini did not return an edited image/);
});

test("animation extraction is capped to four seconds, two frames per second and eight frames", () => {
  const args = buildFrameExtractionArgs("/tmp/input.mp4", "/tmp/frame-%03d.png");
  assert.ok(args.includes("4"));
  assert.ok(args.includes("fps=2,scale=768:-2:flags=lanczos"));
  assert.ok(args.includes("8"));
  assert.ok(args.includes("/tmp/frame-%03d.png"));
});
