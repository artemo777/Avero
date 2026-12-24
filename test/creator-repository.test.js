import test from "node:test";
import assert from "node:assert/strict";
import {
  createCreatorApplication, decideCreatorApplication, deletePendingCreatorApplication, isApprovedCreator,
  getLatestCreatorApplication, recordCreatorVideo, setCreatorApplicationMessage, withdrawPendingCreatorApplication
} from "../src/db/creator-repository.js";

test("creator applications are saved and pending or approved applications cannot be duplicated", async () => {
  const calls = [];
  const prisma = {
    creatorApplication: {
      findFirst: async (args) => { calls.push(["findFirst", args]); return null; },
      create: async ({ data }) => ({ id: "application-1", ...data })
    }
  };
  const result = await createCreatorApplication(prisma, {
    guildId: "guild-1", userId: "user-1", platform: "tiktok",
    profileUrl: "https://www.tiktok.com/@sample", about: "Short videos"
  });
  assert.equal(result.created, true);
  assert.equal(result.application.status, "pending");
  assert.deepEqual(calls[0][1].where.status.in, ["pending", "approved"]);
});

test("existing pending creator applications are returned without creating duplicates", async () => {
  const existing = { id: "application-1", status: "pending" };
  let created = false;
  const prisma = {
    creatorApplication: {
      findFirst: async () => existing,
      create: async () => { created = true; }
    }
  };
  const result = await createCreatorApplication(prisma, {
    guildId: "guild-1", userId: "user-1", platform: "youtube",
    profileUrl: "https://youtube.com/@sample", about: "Videos"
  });
  assert.equal(result.created, false);
  assert.equal(result.application, existing);
  assert.equal(created, false);
});

test("failed creator application delivery removes only pending applications", async () => {
  let deleteArgs;
  const prisma = {
    creatorApplication: {
      deleteMany: async (args) => { deleteArgs = args; return { count: 1 }; }
    }
  };
  await deletePendingCreatorApplication(prisma, "application-1");
  assert.deepEqual(deleteArgs.where, { id: "application-1", status: "pending" });
});

test("creator review changes only pending applications and records the reviewer", async () => {
  const row = { id: "application-1", guildId: "guild-1", status: "pending" };
  let update;
  const prisma = {
    $transaction: async (callback) => callback({
      creatorApplication: {
        findFirst: async () => row,
        updateMany: async (args) => { update = args; row.status = args.data.status; return { count: 1 }; },
        findUnique: async () => row
      }
    })
  };
  const result = await decideCreatorApplication(prisma, {
    applicationId: "application-1", guildId: "guild-1", reviewerId: "staff-1", decision: "approved"
  });
  assert.equal(result.status, "updated");
  assert.equal(result.application.status, "approved");
  assert.equal(update.data.reviewedById, "staff-1");
});

test("creator video records and approval lookups use server and member scope", async () => {
  let videoArgs, lookupArgs, messageArgs;
  const prisma = {
    creatorVideo: { create: async ({ data }) => { videoArgs = data; return data; } },
    creatorApplication: {
      findFirst: async (args) => { lookupArgs = args; return { id: "approved" }; },
      update: async (args) => { messageArgs = args; return args; }
    }
  };
  assert.equal(await isApprovedCreator(prisma, "guild-1", "user-1"), true);
  await recordCreatorVideo(prisma, {
    guildId: "guild-1", userId: "user-1", platform: "youtube",
    videoUrl: "https://youtu.be/example", title: "My video", channelId: "channel-1", messageId: "message-1"
  });
  await setCreatorApplicationMessage(prisma, "application-1", "channel-1", "message-1");
  assert.equal(lookupArgs.where.status, "approved");
  assert.equal(videoArgs.platform, "youtube");
  assert.equal(messageArgs.data.applicationMessageId, "message-1");
});

test("creator applications reject invalid platforms", async () => {
  await assert.rejects(() => createCreatorApplication({}, {
    guildId: "guild-1", userId: "user-1", platform: "unknown",
    profileUrl: "https://example.com", about: "No"
  }), /Choose YouTube or TikTok/);
});


test("Creator Boost conversation persistence is scoped to the application and open state", async () => {
  const calls = [];
  const row = { id: "application-1", guildId: "guild-1", conversationStatus: "not_started" };
  const prisma = {
    creatorApplication: {
      findFirst: async (args) => { calls.push(["findFirst", args]); return row; },
      updateMany: async (args) => { calls.push(["updateMany", args]); return { count: 1 }; },
      findMany: async (args) => { calls.push(["findMany", args]); return [row]; }
    }
  };
  const { getCreatorApplication, setCreatorConversation, closeCreatorConversation,
    getOpenCreatorConversationByThread, listOpenCreatorConversationsForUser } =
    await import("../src/db/creator-repository.js");
  assert.equal(await getCreatorApplication(prisma, "application-1", "guild-1"), row);
  const started = await setCreatorConversation(prisma, "application-1", "guild-1", "thread-1");
  assert.equal(started.count, 1);
  assert.deepEqual(calls[1][1].where, {
    id: "application-1", guildId: "guild-1", conversationStatus: { not: "open" }
  });
  assert.equal((await closeCreatorConversation(prisma, "application-1", "guild-1")).count, 1);
  assert.equal(await getOpenCreatorConversationByThread(prisma, "thread-1"), row);
  assert.deepEqual(await listOpenCreatorConversationsForUser(prisma, "user-1"), [row]);
  assert.equal(calls[4][1].take, 2, "two rows are enough to detect ambiguous active conversations");
  assert.deepEqual(calls[2][1].where, { id: "application-1", guildId: "guild-1", conversationStatus: "open" });
});

test("Creator Boost status lookup is scoped to the current server and member", async () => {
  let args;
  const application = { id: "application-1", status: "pending" };
  const prisma = { creatorApplication: { findFirst: async (value) => { args = value; return application; } } };
  assert.equal(await getLatestCreatorApplication(prisma, "guild-1", "user-1"), application);
  assert.deepEqual(args, {
    where: { guildId: "guild-1", userId: "user-1" },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }]
  });
});

test("Creator Boost withdrawal closes only the applicant's pending application", async () => {
  const calls = [];
  const application = { id: "application-1", guildId: "guild-1", userId: "user-1", status: "pending" };
  const prisma = {
    creatorApplication: {
      findFirst: async () => application,
      updateMany: async (args) => { calls.push(args); return { count: 1 }; }
    }
  };
  const result = await withdrawPendingCreatorApplication(prisma, "guild-1", "user-1");
  assert.equal(result.withdrawn, true);
  assert.equal(result.application.status, "withdrawn");
  assert.deepEqual(calls[0].where, {
    id: "application-1", guildId: "guild-1", userId: "user-1", status: "pending"
  });
  assert.equal(calls[0].data.status, "withdrawn");
  assert.equal(calls[0].data.reviewReason, "Withdrawn by applicant");
});

test("Creator Boost cannot withdraw an approved or missing application", async () => {
  const approved = { id: "application-2", status: "approved" };
  const prisma = { creatorApplication: { findFirst: async () => approved, updateMany: async () => { throw new Error("must not update"); } } };
  const result = await withdrawPendingCreatorApplication(prisma, "guild-1", "user-1");
  assert.equal(result.withdrawn, false);
  assert.equal(result.application, approved);
  const missing = await withdrawPendingCreatorApplication({ creatorApplication: { findFirst: async () => null } }, "guild-1", "user-1");
  assert.deepEqual(missing, { withdrawn: false, application: null });
});
