const REMINDER_COMMANDS = new Set(["daily", "work", "scavenge", "contracts", "games", "pet"]);
function key(guildId, userId) {
  if (typeof guildId !== "string" || !guildId || typeof userId !== "string" || !userId) throw new TypeError("A server and member are required.");
  return { guildId, userId };
}
export function parseReminderTime(value) {
  const match = String(value ?? "").trim().match(/^(?:([01]?\d|2[0-3])):([0-5]\d)$/);
  if (!match) throw new TypeError("Use 24-hour time in HH:MM format, for example 09:30.");
  return Number(match[1]) * 60 + Number(match[2]);
}
export function formatReminderTime(minuteOfDay) {
  const hour = Math.floor(minuteOfDay / 60).toString().padStart(2, "0");
  const minute = (minuteOfDay % 60).toString().padStart(2, "0");
  return hour + ":" + minute;
}
export async function setCommandReminder(prisma, guildId, userId, commandName, minuteOfDay, utcOffsetMinutes = 0) {
  if (!REMINDER_COMMANDS.has(commandName)) throw new TypeError("That command cannot be scheduled.");
  if (!Number.isInteger(minuteOfDay) || minuteOfDay < 0 || minuteOfDay > 1439) throw new RangeError("Reminder time must be within one day.");
  if (!Number.isInteger(utcOffsetMinutes) || utcOffsetMinutes < -720 || utcOffsetMinutes > 840) throw new RangeError("UTC offset must be between -720 and +840 minutes.");
  const where = { ...key(guildId, userId), commandName };
  return prisma.commandReminder.upsert({
    where: { guildId_userId_commandName: where },
    create: { ...where, minuteOfDay, utcOffsetMinutes, enabled: true },
    update: { minuteOfDay, utcOffsetMinutes, enabled: true, lastSentLocalDate: null }
  });
}
export async function listCommandReminders(prisma, guildId, userId) {
  return prisma.commandReminder.findMany({ where: key(guildId, userId), orderBy: [{ minuteOfDay: "asc" }, { commandName: "asc" }] });
}
export async function removeCommandReminder(prisma, guildId, userId, commandName) {
  return prisma.commandReminder.deleteMany({ where: { ...key(guildId, userId), commandName } });
}
export async function deliverDueCommandReminders(client, prisma, now = new Date(), logger = console) {
  const reminders = await prisma.commandReminder.findMany({ where: { enabled: true } });
  let delivered = 0;
  for (const reminder of reminders) {
    const local = new Date(now.getTime() + reminder.utcOffsetMinutes * 60_000);
    const minuteOfDay = local.getUTCHours() * 60 + local.getUTCMinutes();
    const localDate = local.toISOString().slice(0, 10);
    if (minuteOfDay !== reminder.minuteOfDay || reminder.lastSentLocalDate === localDate) continue;
    try {
      const user = await client.users.fetch(reminder.userId);
      await user.send({
        content: "⏰ A little Avero reminder: time for **/" + reminder.commandName + "**. You're in control—run it whenever you're ready.",
        allowedMentions: { parse: [] }
      });
      await prisma.commandReminder.update({
        where: { guildId_userId_commandName: { guildId: reminder.guildId, userId: reminder.userId, commandName: reminder.commandName } },
        data: { lastSentLocalDate: localDate }
      });
      delivered += 1;
    } catch (error) {
      // Mark failed DM attempts for the day too, so closed DMs never cause a retry loop.
      await prisma.commandReminder.updateMany({
        where: { guildId: reminder.guildId, userId: reminder.userId, commandName: reminder.commandName },
        data: { lastSentLocalDate: localDate }
      }).catch(() => {});
      logger.warn?.("Avero reminder could not be delivered for user " + reminder.userId + ": " + (error?.message ?? error));
    }
  }
  return delivered;
}
export { REMINDER_COMMANDS };
