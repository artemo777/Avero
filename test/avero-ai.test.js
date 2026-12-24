import test from "node:test";
import assert from "node:assert/strict";
import { tokenizePrefixArguments, resolvePrefixCommandName, parseCommandArguments, PREFIX_COMMAND_ALIASES } from "../src/bot/prefix-router.js";
import { commands } from "../src/bot/commands/index.js";
import { answerAveroQuestion, resetAveroAiCooldownsForTests } from "../src/bot/ai.js";

test("every Avero prefix alias resolves to a registered slash command", () => {
  const names = new Set(commands.map((command) => command.data.name));
  for (const target of Object.values(PREFIX_COMMAND_ALIASES)) assert.ok(names.has(target), "unknown prefix alias target: " + target);
});

test("Avero reputation prefix aliases resolve to the registered /rep command", () => {
  assert.equal(resolvePrefixCommandName("rep"), "rep");
  assert.equal(resolvePrefixCommandName("reputation"), "rep");
});

test("Avero prefix mentionable options resolve either a member or role", () => {
  const role = { id: "12345678901234567", name: "Staff" };
  const message = {
    guild: {
      members: { cache: new Map() },
      channels: { cache: new Map() },
      roles: { cache: new Map([[role.id, role]]) }
    }
  };
  const command = {
    data: { name: "example", options: [{ type: 9, name: "target", required: true }] }
  };
  const parsed = parseCommandArguments(command, ["<@&" + role.id + ">"], message);
  assert.equal(parsed.options.getMentionable("target"), role);
});

test("Avero prefix parser rejects invalid required choices and booleans", () => {
  const message = { guild: { members: { cache: new Map() }, channels: { cache: new Map() }, roles: { cache: new Map() } } };
  const platformCommand = {
    data: { name: "creator", options: [{ type: 3, name: "platform", required: true, choices: [{ name: "YouTube", value: "youtube" }] }] }
  };
  const booleanCommand = {
    data: { name: "privacy", options: [{ type: 5, name: "track_invites", required: true }] }
  };
  assert.throws(() => parseCommandArguments(platformCommand, ["twitch"], message), /valid option/);
  assert.throws(() => parseCommandArguments(booleanCommand, ["maybe"], message), /Invalid value/);
});

test("Avero prefix integer arguments reject partial numeric strings", () => {
  const command = {
    data: { name: "example", options: [{ type: 4, name: "amount", required: true }] }
  };
  const message = { guild: { members: { cache: new Map() }, channels: { cache: new Map() }, roles: { cache: new Map() } } };
  const parsed = parseCommandArguments(command, ["12coins"], message);
  assert.equal(parsed.options.getInteger("amount"), null);
});

test("Avero prefix tokenizer preserves quoted multi-word arguments", () => {
  assert.deepEqual(tokenizePrefixArguments('config set "welcome channel" #general'), [
    "config", "set", "welcome channel", "#general"
  ]);
});

test("Avero prefix tokenizer handles single quotes and empty input", () => {
  assert.deepEqual(tokenizePrefixArguments("profile bio 'hello there'"), ["profile", "bio", "hello there"]);
  assert.deepEqual(tokenizePrefixArguments(""), []);
});

test("AI helper gives a setup hint when no Gemini key is configured", async () => {
  resetAveroAiCooldownsForTests();
  const result = await answerAveroQuestion({
    message: { author: { id: "member-1" }, content: "avero hello" },
    commands: [],
    env: {}
  });
  assert.match(result, /GEMINI_API_KEY/);
});

test("AI answers ordinary questions with the current UTC date and time anchor", async () => {
  resetAveroAiCooldownsForTests();
  let requestBody;
  const result = await answerAveroQuestion({
    message: { author: { id: "member-math" }, content: "avero what's 2+2?" },
    commands: [{ data: { name: "balance", description: "Check balance.", options: [] } }],
    env: { GEMINI_API_KEY: "test-key" },
    clock: () => new Date("2026-12-21T08:30:00.000Z"),
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "4" }] } }] }) };
    }
  });
  assert.equal(result, "4");
  const instruction = requestBody.systemInstruction.parts[0].text;
  assert.match(instruction, /not limited to Discord commands/i);
  assert.match(instruction, /Current date and time reference \(UTC\): 2026-12-21T08:30:00\.000Z/);
  assert.match(instruction, /Do not claim an earlier year is the current year/i);
  assert.doesNotMatch(instruction, /Only answer questions about the command catalogue/i);
  assert.equal(requestBody.tools, undefined);
});

test("explicit remember requests are saved against the invoking Discord user", async () => {
  resetAveroAiCooldownsForTests();
  const rows = [];
  const prisma = {
    aiMemory: {
      findMany: async () => [],
      findUnique: async () => null,
      count: async () => rows.length,
      upsert: async ({ create }) => {
        const row = { id: "memory-1", ...create, createdAt: new Date(), updatedAt: new Date() };
        rows.push(row);
        return row;
      },
      deleteMany: async () => ({ count: 0 })
    }
  };
  let call = 0;
  const result = await answerAveroQuestion({
    message: { author: { id: "discord-user-123" }, content: "avero remember that I prefer Swedish" },
    env: { GEMINI_API_KEY: "test-key" },
    prisma,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.ok(body.tools?.[0]?.functionDeclarations.some((entry) => entry.name === "save_memory"));
      call += 1;
      if (call === 1) {
        return { ok: true, json: async () => ({ candidates: [{ content: {
          role: "model",
          parts: [{ functionCall: { name: "save_memory", args: { content: "Prefers Swedish", category: "language" } } }]
        } }] }) };
      }
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "I'll use Swedish in future conversations." }] } }] }) };
    }
  });
  assert.equal(result, "I'll use Swedish in future conversations.");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].userId, "discord-user-123");
  assert.equal(rows[0].content, "Prefers Swedish");
});

test("AI helper accepts a slash-command prompt without a Message object", async () => {
  resetAveroAiCooldownsForTests();
  let requestBody;
  const result = await answerAveroQuestion({
    prompt: "Explain Components V2 in one sentence.",
    userId: "slash-user-1",
    commands: [],
    env: { GEMINI_API_KEY: "test-key" },
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "Components V2 is Discord's newer message layout system." }] } }] }) };
    }
  });
  assert.equal(result, "Components V2 is Discord's newer message layout system.");
  assert.equal(requestBody.contents[0].parts[0].text, "Explain Components V2 in one sentence.");
  assert.match(requestBody.systemInstruction.parts[0].text, /Current date and time reference \(UTC\):/);
});
