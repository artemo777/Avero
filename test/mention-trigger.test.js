import assert from "node:assert/strict";
import test from "node:test";
import { hasExplicitAveroMention } from "../src/bot/mention-trigger.js";

test("an explicit @Avero mention opens the intro", () => {
  const message = { content: "hey <@avero-id>" };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), true);
});

test("an explicit nickname mention token opens the intro", () => {
  const message = { content: "hey <@!avero-id>" };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), true);
});

test("reply metadata containing Avero does not count as an explicit mention", () => {
  const message = {
    content: "thanks for the intro",
    reference: { messageId: "message-id" },
    mentions: { users: { has: (id) => id === "avero-id" }, repliedUser: { id: "avero-id" } }
  };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), false);
});

test("a reply to another member does not open the intro", () => {
  const message = {
    content: "thanks",
    reference: { messageId: "message-id" },
    mentions: { users: { has: () => false }, repliedUser: { id: "another-user" } }
  };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), false);
});

test("a reply with an actual explicit @Avero token still opens the intro", () => {
  const message = {
    content: "I need help <@avero-id>",
    reference: { messageId: "message-id" },
    mentions: { users: { has: () => true }, repliedUser: { id: "another-user" } }
  };
  assert.equal(hasExplicitAveroMention(message, "avero-id"), true);
});

test("missing message content or bot ID never opens the intro", () => {
  assert.equal(hasExplicitAveroMention({ mentions: { users: { has: () => true } } }, "avero-id"), false);
  assert.equal(hasExplicitAveroMention({ content: "<@avero-id>" }, null), false);
});
