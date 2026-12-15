import test from "node:test";
import assert from "node:assert/strict";
import {
  deliverDueCommandReminders, formatReminderTime, parseReminderTime, setCommandReminder
} from "../src/db/reminder-repository.js";

test("reminder time parsing accepts 24-hour HH:MM and rejects invalid values", () => {
  assert.equal(parseReminderTime("09:30"), 570);
  assert.equal(parseReminderTime("23:59"), 1439);
  assert.equal(formatReminderTime(570), "09:30");
  assert.throws(() => parseReminderTime("24:00"), /24-hour time/);
  assert.throws(() => parseReminderTime("9.30"), /24-hour time/);
});

test("reminder setup stores a per-member command and UTC offset", async () => {
  let args;
  const prisma = { commandReminder: { upsert: async (value) => { args = value; return value; } } };
  await setCommandReminder(prisma, "guild", "user", "daily", 570, 120);
  assert.equal(args.create.minuteOfDay, 570);
  assert.equal(args.create.utcOffsetMinutes, 120);
  assert.equal(args.create.enabled, true);
  await assert.rejects(() => setCommandReminder(prisma, "guild", "user", "admin", 570, 0), /cannot be scheduled/);
});

test("due reminders are sent once at the configured local minute", async () => {
  const sent = [];
  const updated = [];
  const reminder = {
    id: "reminder-1", guildId: "guild", userId: "user", commandName: "daily",
    minuteOfDay: 570, utcOffsetMinutes: 0, lastSentLocalDate: null
  };
  const prisma = {
    commandReminder: {
      findMany: async () => [reminder],
      updateMany: async (args) => { updated.push(args); return { count: 1 }; }
    }
  };
  const client = { users: { fetch: async () => ({ send: async (payload) => sent.push(payload) }) } };
  const count = await deliverDueCommandReminders(client, prisma, new Date("2026-12-15T09:30:12.000Z"));
  assert.equal(count, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /\/daily/);
  assert.deepEqual(sent[0].allowedMentions, { parse: [] });
  assert.equal(updated[0].data.lastSentLocalDate, "2026-12-15");
});
