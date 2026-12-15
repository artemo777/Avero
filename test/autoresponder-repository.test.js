import assert from "node:assert/strict";
import test from "node:test";
import {
  createAutoResponseRule,
  updateAutoResponseRule
} from "../src/db/autoresponder-repository.js";

function makePrisma() {
  const calls = [];
  return {
    calls,
    autoResponseRule: {
      create: async (args) => { calls.push(["create", args]); return args.data; },
      updateMany: async (args) => { calls.push(["updateMany", args]); return { count: 1 }; }
    }
  };
}

test("does not send UI-only mediaAttached metadata to Prisma when creating a rule", async () => {
  const prisma = makePrisma();
  const guildId = "1563505183382839316";
  const data = {
    name: "Media response",
    trigger: "hello",
    responseContent: "__AVERO_MEDIA_V1__file.png|image/png\\nHello",
    mediaAttached: true,
    randomResponses: []
  };
  const saved = await createAutoResponseRule(prisma, guildId, data);
  assert.equal(saved.name, data.name);
  assert.equal(saved.responseContent, data.responseContent);
  assert.equal("mediaAttached" in prisma.calls[0][1].data, false);
  assert.equal(prisma.calls[0][1].data.guildId, guildId);
});

test("does not send UI-only mediaAttached metadata to Prisma when updating a rule", async () => {
  const prisma = makePrisma();
  await updateAutoResponseRule(prisma, "1563505183382839316", "rule-id", {
    responseContent: "updated",
    mediaAttached: false
  });
  assert.equal("mediaAttached" in prisma.calls[0][1].data, false);
  assert.equal(prisma.calls[0][1].data.responseContent, "updated");
});
