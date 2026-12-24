import test from "node:test";
import assert from "node:assert/strict";
import {
  startCreatorConversation, showCreatorConversationReplyModal,
  handleCreatorConversationReplyModal, handleCreatorApplicantDM,
  handleCreatorStaffThreadMessage
} from "../src/bot/creator-conversations.js";

function fakeThread() {
  const sent = [];
  return {
    id: "thread-1", archived: false, sent,
    isThread: () => true,
    members: { add: async () => {} },
    send: async (payload) => { sent.push(payload); return payload; },
    setArchived: async function (value) { this.archived = value; },
    delete: async () => {}
  };
}

test("Creator Boost staff can start a private DM conversation from an application", async () => {
  const thread = fakeThread();
  let saved, dm;
  const applicant = { send: async (payload) => { dm = payload; } };
  const channel = {
    type: 0,
    permissionsFor: () => ({ has: () => true }),
    threads: { create: async (options) => { assert.equal(options.type, 12); return thread; } }
  };
  const interaction = {
    guild: { name: "Test server", members: { me: {}, fetchMe: async () => ({}) }, channels: { fetch: async () => null } },
    channel, user: { id: "staff-1" },
    client: { users: { fetch: async () => applicant } }
  };
  const prisma = {
    creatorApplication: {
      updateMany: async (args) => { saved = args; return { count: 1 }; }
    }
  };
  const result = await startCreatorConversation(interaction, prisma, {
    id: "application-1", guildId: "guild-1", userId: "applicant-1",
    conversationStatus: "not_started", conversationThreadId: null
  });
  assert.equal(result.created, true);
  assert.equal(saved.data.conversationStatus, "open");
  assert.equal(saved.data.conversationThreadId, "thread-1");
  assert.equal(thread.sent.length, 1);
  assert.equal(dm.flags & (1 << 15), 1 << 15);
  assert.equal(dm.components[0].toJSON().components.at(-1).components[0].custom_id, "avero-creator-dm|reply|application-1");
});

test("Creator Boost conversation startup rejects missing private-thread permissions", async () => {
  const interaction = {
    guild: { members: { me: {} } },
    channel: { type: 0, permissionsFor: () => ({ has: () => false }), threads: { create: async () => { throw new Error("must not create"); } } }
  };
  await assert.rejects(() => startCreatorConversation(interaction, {}, {
    id: "application-1", guildId: "guild-1", userId: "applicant-1", conversationStatus: "not_started"
  }), /Create Private Threads/);
});

test("applicant DM reply button opens a modal tied to its application", async () => {
  let modal;
  const interaction = {
    customId: "avero-creator-dm|reply|application-1",
    showModal: async (value) => { modal = value; }
  };
  await showCreatorConversationReplyModal(interaction);
  assert.equal(modal.toJSON().custom_id, "avero-creator-dm-reply|application-1");
});

test("applicant modal replies are delivered only to their own active application thread", async () => {
  const sent = [];
  const thread = { isThread: () => true, archived: false, send: async (payload) => sent.push(payload) };
  const interaction = {
    customId: "avero-creator-dm-reply|application-1",
    user: { id: "applicant-1", username: "Creator" },
    fields: { getTextInputValue: () => "Here is more information." },
    client: { channels: { fetch: async () => thread } },
    deferReply: async () => {},
    editReply: async (payload) => { interaction.response = payload; }
  };
  const prisma = {
    creatorApplication: {
      findFirst: async (args) => {
        assert.deepEqual(args.where, { id: "application-1", userId: "applicant-1", conversationStatus: "open" });
        return { id: "application-1", conversationThreadId: "thread-1" };
      }
    }
  };
  await handleCreatorConversationReplyModal(interaction, prisma);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /Here is more information/);
  assert.equal(interaction.response.flags & (1 << 15), 1 << 15);
  const panel = interaction.response.components[0].toJSON();
  assert.ok(panel.components.some((component) => component.content?.includes("Reply sent")));
});

test("plain applicant DMs are forwarded when exactly one conversation is open", async () => {
  const sent = [];
  const thread = { isThread: () => true, archived: false, send: async (payload) => sent.push(payload) };
  const message = {
    content: "Thanks, I can share examples.",
    author: { id: "applicant-1", username: "Creator" },
    client: { channels: { fetch: async () => thread } },
    react: async () => {}
  };
  const prisma = { creatorApplication: { findMany: async () => [{ id: "application-1", conversationThreadId: "thread-1" }] } };
  assert.equal(await handleCreatorApplicantDM(message, prisma), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /Thanks, I can share examples/);
});

test("applicant DM replies reopen auto-archived staff threads", async () => {
  const sent = [];
  let reopened = false;
  const thread = {
    isThread: () => true, archived: true,
    setArchived: async (value) => { reopened = value === false; thread.archived = false; },
    send: async (payload) => sent.push(payload)
  };
  const message = {
    content: "Following up on my application.",
    author: { id: "applicant-1", username: "Creator" },
    client: { channels: { fetch: async () => thread } },
    react: async () => {}
  };
  const prisma = { creatorApplication: { findMany: async () => [{ id: "application-1", conversationThreadId: "thread-1" }] } };
  assert.equal(await handleCreatorApplicantDM(message, prisma), true);
  assert.equal(reopened, true);
  assert.equal(sent.length, 1);
});

test("unrelated Discord threads are ignored without a database lookup", async () => {
  const message = { channel: { id: "thread-other", name: "general discussion", type: 11 } };
  const prisma = { creatorApplication: { findFirst: async () => { throw new Error("unexpected database lookup"); } } };
  assert.equal(await handleCreatorStaffThreadMessage(message, prisma), false);
});

test("staff replies from the private thread are sent to the applicant by DM", async () => {
  let dm;
  const message = {
    channel: { id: "thread-1", name: "Creator · application-1", type: 12 },
    member: { displayName: "Reviewer", roles: { cache: new Map([["role-1", {}]]) }, permissions: { has: () => false } },
    author: { username: "reviewer" },
    content: "Could you share your posting schedule?",
    client: { users: { fetch: async () => ({ send: async (payload) => { dm = payload; } }) } },
    react: async () => {}
  };
  const prisma = {
    creatorApplication: { findFirst: async () => ({ id: "application-1", guildId: "12345678901234567", userId: "applicant-1" }) },
    guildSettings: { findUnique: async () => ({ creatorBoostSettings: { reviewerRoleIds: ["role-1"] } }), upsert: async () => ({ creatorBoostSettings: { reviewerRoleIds: ["role-1"] } }) }
  };
  assert.equal(await handleCreatorStaffThreadMessage(message, prisma), true);
  assert.match(dm.content, /posting schedule/);
});
