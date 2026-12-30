import test from "node:test";
import assert from "node:assert/strict";
import { tokenizePrefixArguments, resolvePrefixCommandName, parseCommandArguments, PREFIX_COMMAND_ALIASES, parseAveroImageRequest } from "../src/bot/prefix-router.js";
import { commands } from "../src/bot/commands/index.js";
import { answerAveroQuestion, generateAveroImage, resetAveroAiCooldownsForTests } from "../src/bot/ai.js";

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
  assert.throws(() => parseCommandArguments(command, ["12coins"], message), /Invalid value for amount/);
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
  assert.match(instruction, /default voice is cool, concise, confident/i);
  assert.match(instruction, /Roast calibration/i);
  assert.match(instruction, /Serious-mode override/i);
  assert.match(instruction, /Never pretend a slash command was run/i);
  assert.match(instruction, /Use an available, explicitly declared tool/i);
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


test("Avero AI can create a private reminder for the invoking user and server", async () => {
  resetAveroAiCooldownsForTests();
  let upsertArgs;
  let requestCount = 0;
  const prisma = {
    aiMemory: { findMany: async () => [] },
    commandReminder: {
      upsert: async (args) => {
        upsertArgs = args;
        return { commandName: args.create.commandName, minuteOfDay: args.create.minuteOfDay, utcOffsetMinutes: args.create.utcOffsetMinutes };
      }
    }
  };
  const result = await answerAveroQuestion({
    prompt: "Remind me to do daily at 09:30 UTC+2",
    userId: "reminder-user-1",
    guildId: "reminder-guild-1",
    prisma,
    env: { GEMINI_API_KEY: "test-key" },
    fetchImpl: async (_url, options) => {
      requestCount += 1;
      const body = JSON.parse(options.body);
      const declarations = body.tools[0].functionDeclarations;
      assert.ok(declarations.some((entry) => entry.name === "set_command_reminder"));
      if (requestCount === 1) {
        return { ok: true, json: async () => ({ candidates: [{ content: {
          role: "model",
          parts: [{ functionCall: { name: "set_command_reminder", args: { command: "daily", time: "09:30", utc_offset_minutes: 120 } } }]
        } }] }) };
      }
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "Your daily reminder is set for 09:30 (UTC+2)." }] } }] }) };
    }
  });
  assert.equal(result, "Your daily reminder is set for 09:30 (UTC+2).");
  assert.equal(upsertArgs.create.userId, "reminder-user-1");
  assert.equal(upsertArgs.create.guildId, "__avero_global__");
  assert.equal(upsertArgs.create.commandName, "daily");
  assert.equal(upsertArgs.create.minuteOfDay, 570);
  assert.equal(upsertArgs.create.utcOffsetMinutes, 120);
});

test("Avero AI reminder actions reject invalid offsets", async () => {
  resetAveroAiCooldownsForTests();
  let requestCount = 0;
  const prisma = {
    aiMemory: { findMany: async () => [] },
    commandReminder: { upsert: async () => { throw new Error("Should not write invalid reminder"); } }
  };
  const result = await answerAveroQuestion({
    prompt: "Set a reminder",
    userId: "reminder-user-2",
    guildId: "reminder-guild-2",
    prisma,
    env: { GEMINI_API_KEY: "test-key" },
    fetchImpl: async () => {
      requestCount += 1;
      if (requestCount === 1) return { ok: true, json: async () => ({ candidates: [{ content: {
        role: "model",
        parts: [{ functionCall: { name: "set_command_reminder", args: { command: "daily", time: "09:30", utc_offset_minutes: 9999 } } }]
      } }] }) };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "That UTC offset is invalid." }] } }] }) };
    }
  });
  assert.equal(result, "That UTC offset is invalid.");
});


test("Avero AI can list and remove only the invoking user's command reminders", async () => {
  resetAveroAiCooldownsForTests();
  const calls = [];
  let requestCount = 0;
  const prisma = {
    aiMemory: { findMany: async () => [] },
    commandReminder: {
      findMany: async (args) => { calls.push({ kind: "list", args }); return [{ commandName: "daily", minuteOfDay: 540, utcOffsetMinutes: 60 }]; },
      deleteMany: async (args) => { calls.push({ kind: "remove", args }); return { count: 1 }; }
    }
  };
  const prompts = ["What reminders do I have?", "Remove my daily reminder."];
  const toolCalls = [
    { name: "list_command_reminders", args: {} },
    { name: "remove_command_reminder", args: { command: "daily" } }
  ];
  for (let i = 0; i < prompts.length; i += 1) {
    requestCount = 0;
    const result = await answerAveroQuestion({
      prompt: prompts[i],
      userId: "reminder-user-list-remove",
      guildId: "reminder-guild-list-remove",
      prisma,
      env: { GEMINI_API_KEY: "test-key" },
      now: () => 200000 + i * 10000,
      fetchImpl: async () => {
        requestCount += 1;
        if (requestCount === 1) return { ok: true, json: async () => ({ candidates: [{ content: {
          role: "model",
          parts: [{ functionCall: { name: toolCalls[i].name, args: toolCalls[i].args } }]
        } }] }) };
        return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "Done." }] } }] }) };
      }
    });
    assert.equal(result, "Done.");
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0].kind, "list");
  assert.deepEqual(calls[0].args.where, { guildId: "__avero_global__", userId: "reminder-user-list-remove" });
  assert.equal(calls[1].kind, "remove");
  assert.deepEqual(calls[1].args.where, { guildId: "__avero_global__", userId: "reminder-user-list-remove", commandName: "daily" });
});

test("Avero recognizes natural image-generation phrases without swallowing ordinary prompts", () => {
  assert.equal(parseAveroImageRequest("generate picture of a cat with a red shirt"), "a cat with a red shirt");
  assert.equal(parseAveroImageRequest("create an image of a tiny space station"), "a tiny space station");
  assert.equal(parseAveroImageRequest("make me a photo of a mountain lake"), "a mountain lake");
  assert.equal(parseAveroImageRequest("what is a picture of a cat?"), null);
});

test("Avero image generation requests one small image and returns it in memory", async () => {
  resetAveroAiCooldownsForTests();
  let requestBody;
  const result = await generateAveroImage({
    prompt: "a cat wearing a red shirt",
    userId: "image-user-1",
    env: { GEMINI_API_KEY: "test-key" },
    fetchImpl: async (url, options) => {
      assert.match(url, /gemini-3\.1-flash-lite-image:generateContent/);
      requestBody = JSON.parse(options.body);
      return { ok: true, json: async () => ({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: Buffer.from("tiny-image").toString("base64") } }] } }]
      }) };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.filename, "avero-generated.png");
  assert.equal(result.buffer.toString(), "tiny-image");
  assert.deepEqual(requestBody.generationConfig.responseModalities, ["IMAGE"]);
  assert.deepEqual(requestBody.generationConfig.imageConfig, { aspectRatio: "1:1", imageSize: "1K" });
});

test("Avero keeps a bounded private conversation context for follow-up questions", async () => {
  resetAveroAiCooldownsForTests();
  let timestamp = 100000;
  const requests = [];
  const common = { author: { id: "context-user" }, guildId: "guild-1", channelId: "channel-1" };
  const fetchImpl = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const text = requests.length === 1 ? "We were discussing a trip to Oslo." : "Pack layers and a rain jacket for Oslo.";
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) };
  };
  await answerAveroQuestion({ message: { ...common, content: "avero I am planning a trip to Oslo" }, env: { GEMINI_API_KEY: "test-key" }, fetchImpl, now: () => timestamp });
  timestamp += 9000;
  await answerAveroQuestion({ message: { ...common, content: "avero what should I pack?" }, env: { GEMINI_API_KEY: "test-key" }, fetchImpl, now: () => timestamp });
  assert.equal(requests[1].contents[0].parts[0].text, "I am planning a trip to Oslo");
  assert.equal(requests[1].contents[1].parts[0].text, "We were discussing a trip to Oslo.");
  assert.equal(requests[1].contents[2].parts[0].text, "what should I pack?");
});
