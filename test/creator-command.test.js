import test from "node:test";
import assert from "node:assert/strict";
import { canReviewCreatorApplication, creatorCommand, creatorResponseIsEphemeral, normalizeCreatorPlatform, normalizeCreatorProfileUrl, showCreatorApplicationModal, showCreatorRejectionModal, validateCreatorUrl } from "../src/bot/commands/creator.js";
import { PermissionFlagsBits } from "discord.js";

test("creator profile and video links must use HTTPS and the selected platform", () => {
  assert.equal(validateCreatorUrl("https://www.youtube.com/@sample", "youtube"), true);
  assert.equal(validateCreatorUrl("https://youtu.be/abc123", "youtube"), true);
  assert.equal(validateCreatorUrl("https://www.tiktok.com/@sample", "tiktok"), true);
  assert.equal(normalizeCreatorProfileUrl("https://www.tiktok.com/@lightxdiscord\\u2060"), "https://www.tiktok.com/@lightxdiscord");
  assert.equal(normalizeCreatorProfileUrl("https://www.tiktok.com/@lightxdiscord%E2%81%A0"), "https://www.tiktok.com/@lightxdiscord");
  assert.equal(validateCreatorUrl("https://www.tiktok.com/@lightxdiscord\\u2060", "tiktok"), true);
  assert.equal(normalizeCreatorProfileUrl("https://www.tiktok.com/@sample\\u200B"), "https://www.tiktok.com/@sample");
  assert.equal(normalizeCreatorProfileUrl("https://www.tiktok.com/@sample%EF%BB%BF"), "https://www.tiktok.com/@sample");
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


test("rejecting a Creator Boost application opens a required reason modal", async () => {
  let modal;
  const interaction = {
    showModal: async (value) => { modal = value; return true; }
  };
  await showCreatorRejectionModal(interaction, "application-123");
  const payload = modal.toJSON();

  assert.equal(payload.custom_id, "avero-creator-reject|application-123");
  assert.equal(payload.title, "Reject creator application");
  assert.equal(payload.components.length, 1);
  assert.equal(payload.components[0].component.custom_id, "reason");
  assert.equal(payload.components[0].component.required, true);
  assert.equal(payload.components[0].component.style, 2);
  assert.equal(payload.components[0].component.min_length, 3);
  assert.equal(payload.components[0].component.max_length, 500);
});

test("Creator Boost keeps personal actions private and its leaderboard public", () => {
  for (const action of ["apply", "status", "withdraw", "submit", "dashboard", "privacy", "connect", "disconnect"]) {
    assert.equal(creatorResponseIsEphemeral(action), true, action + " should be private");
  }
  assert.equal(creatorResponseIsEphemeral("leaderboard"), false);
});

test("Creator Boost application form normalizes supported platforms", () => {
  assert.equal(normalizeCreatorPlatform(" YouTube "), "youtube");
  assert.equal(normalizeCreatorPlatform("YT"), "youtube");
  assert.equal(normalizeCreatorPlatform("Tik Tok"), "tiktok");
  assert.equal(normalizeCreatorPlatform("Twitch"), null);
  assert.equal(normalizeCreatorPlatform(""), null);
});

test("creator apply opens a private three-field Discord modal with no slash-command options", async () => {
  let modal;
  const interaction = {
    user: { id: "12345678901234567" },
    showModal: async (value) => { modal = value; return true; }
  };
  await showCreatorApplicationModal(interaction);
  const payload = modal.toJSON();

  assert.equal(payload.custom_id, "avero-creator-apply|12345678901234567");
  assert.equal(payload.title, "Creator Boost application");
  assert.equal(payload.components.length, 3);
  assert.ok(payload.components.every((label) => label.type === 18), "all modal fields use Discord Label components");
  assert.deepEqual(payload.components.map((label) => label.component.custom_id), ["platform", "profile_url", "about"]);
  assert.deepEqual(payload.components.map((label) => label.description), [
    "Select YouTube or TikTok.",
    "Paste your public creator profile link, not a video link.",
    "Share your niche, style and what you would bring to the server (500 characters max)."
  ]);

  const apply = creatorCommand.data.options.find((option) => option.name === "apply");
  assert.ok(apply);
  assert.equal(apply.options, undefined);
});
