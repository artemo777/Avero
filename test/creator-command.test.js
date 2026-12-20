import test from "node:test";
import assert from "node:assert/strict";
import { canReviewCreatorApplication, validateCreatorUrl } from "../src/bot/commands/creator.js";
import { PermissionFlagsBits } from "discord.js";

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

test("Creator Boost reviewer role access supports cached and raw Discord member role shapes", () => {
  const roleId = "12345678901234567";
  const memberWithCache = { roles: { cache: new Map([[roleId, {}]]) } };
  const memberWithRawRoles = { roles: [roleId] };
  const memberWithoutRole = { roles: { cache: new Map() } };
  const noAdmin = { has: () => false };
  const admin = { has: (permission) => permission === PermissionFlagsBits.ManageGuild };

  assert.equal(canReviewCreatorApplication(memberWithCache, [roleId], noAdmin), true);
  assert.equal(canReviewCreatorApplication(memberWithRawRoles, [roleId], noAdmin), true);
  assert.equal(canReviewCreatorApplication(memberWithoutRole, [roleId], noAdmin), false);
  assert.equal(canReviewCreatorApplication(memberWithoutRole, [roleId], admin), true);
  assert.equal(canReviewCreatorApplication(memberWithCache, [], noAdmin), false);
  assert.equal(canReviewCreatorApplication(memberWithCache, [], admin), true);
});
