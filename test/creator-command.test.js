import test from "node:test";
import assert from "node:assert/strict";
import { validateCreatorUrl } from "../src/bot/commands/creator.js";

test("creator profile and video links must use HTTPS and the selected platform", () => {
  assert.equal(validateCreatorUrl("https://www.youtube.com/@sample", "youtube"), true);
  assert.equal(validateCreatorUrl("https://youtu.be/abc123", "youtube"), true);
  assert.equal(validateCreatorUrl("https://www.tiktok.com/@sample", "tiktok"), true);
  assert.equal(validateCreatorUrl("http://www.youtube.com/@sample", "youtube"), false);
  assert.equal(validateCreatorUrl("https://example.com/video", "youtube"), false);
  assert.equal(validateCreatorUrl("https://www.youtube.com/@sample", "tiktok"), false);
  assert.equal(validateCreatorUrl("javascript:alert(1)", "youtube"), false);
  assert.equal(validateCreatorUrl("https://user:pass@youtube.com/@sample", "youtube"), false);
});
