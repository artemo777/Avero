import assert from "node:assert/strict";
import test from "node:test";
import { isAveroMentionOrReply } from "../src/bot/mention-trigger.js";

test("explicit @Avero mention opens the intro", async () => {
  const message = { mentions: { users: { has: (id) => id === "avero-id" } } };
  assert.equal(await isAveroMentionOrReply(message, "avero-id"), true);
});

test("a reply to Avero opens the intro even without a ping", async () => {
  const message = {
    reference: { messageId: "message-id" },
    mentions: { users: { has: () => false } },
    fetchReference: async () => ({ author: { id: "avero-id" } })
  };
  assert.equal(await isAveroMentionOrReply(message, "avero-id"), true);
});

test("a reply to another member does not open the intro", async () => {
  const message = {
    reference: { messageId: "message-id" },
    mentions: { users: { has: () => false } },
    fetchReference: async () => ({ author: { id: "another-user" } })
  };
  assert.equal(await isAveroMentionOrReply(message, "avero-id"), false);
});

test("an unavailable referenced message safely does not open the intro", async () => {
  const message = {
    reference: { messageId: "deleted-message" },
    mentions: { users: { has: () => false } },
    fetchReference: async () => { throw new Error("Unknown message"); }
  };
  assert.equal(await isAveroMentionOrReply(message, "avero-id"), false);
});
