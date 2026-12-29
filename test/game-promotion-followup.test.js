import test from "node:test";
import assert from "node:assert/strict";
import { renderPromotionAnnouncement } from "../src/bot/game-ui.js";

test("promotion announcements use a compatible text follow-up instead of Components V2", () => {
  const userId = "12345678901234567";
  const payload = renderPromotionAnnouncement({
    promoted: true,
    promotion: 2,
    job: { name: "Community Designer" }
  }, userId);

  assert.equal(typeof payload.content, "string");
  assert.match(payload.content, /Promotion unlocked/);
  assert.match(payload.content, /Level II/);
  assert.match(payload.content, /Community Designer/);
  assert.match(payload.content, /Promotion unlocked!\n<@12345678901234567> congratulations/);
  assert.match(payload.content, /!\n\n-# Manager's note:/);
  assert.doesNotMatch(payload.content, /\\\\n/);
  assert.deepEqual(payload.allowedMentions, { users: [userId] });
  assert.equal(payload.components, undefined);
  assert.equal(payload.flags, undefined);
});

test("no promotion means no follow-up announcement", () => {
  assert.equal(renderPromotionAnnouncement({ promoted: false }, "12345678901234567"), null);
});
