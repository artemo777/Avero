import assert from "node:assert/strict";
import test from "node:test";
import { hasExplicitAveroMention } from "../src/bot/mention-trigger.js";

test("explicit @Avero mention opens the intro", () => {
  const message = { mentions: { users: { has: (id) => id === "avero-id" } } };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), true);
});

test("a reply to Avero without an explicit mention does not open the intro", () => {
  const message = {
    reference: { messageId: "message-id" },
    mentions: { users: { has: () => false }, repliedUser: { id: "avero-id" } }
  };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), false);
});

test("a reply to another member does not open the intro", () => {
  const message = {
    reference: { messageId: "message-id" },
    mentions: { users: { has: () => false }, repliedUser: { id: "another-user" } }
  };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), false);
});

test("a reply that explicitly @mentions Avero still opens the intro", () => {
  const message = {
    reference: { messageId: "message-id" },
    mentions: { users: { has: (id) => id === "avero-id" }, repliedUser: { id: "another-user" } }
  };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), true);
});
