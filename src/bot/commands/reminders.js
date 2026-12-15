import { MessageFlags } from "discord.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import { formatReminderTime, listCommandReminders, parseReminderTime, removeCommandReminder, setCommandReminder, REMINDER_COMMANDS } from "../../db/reminder-repository.js";

const commandChoices = [...REMINDER_COMMANDS].map((name) => ({ name: "/" + name, value: name }));
function formatUtcOffset(minutes) {
  const sign = minutes >= 0 ? "+" : "-";
  const absolute = Math.abs(minutes);
  return "UTC" + sign + Math.floor(absolute / 60).toString().padStart(2, "0") + ":" + (absolute % 60).toString().padStart(2, "0");
}
function reminderPanel(rows, notice = "") {
  const sections = rows.length ? rows.map((row) => {
    return "**/" + row.commandName + "** · " + formatReminderTime(row.minuteOfDay) + " · " + formatUtcOffset(row.utcOffsetMinutes);
  }) : ["No reminders set yet. Use /reminders set to add one."];
  return gamePayload(createGamePanel({
    title: "Your command reminders",
    eyebrow: "AVERO / REMINDERS",
    description: (notice ? notice + "\n\n" : "") + "Reminders are opt-in and sent by DM. Times use your chosen UTC offset. You can remove any reminder whenever you like.",
    sections,
    footer: "NO UNSOLICITED REMINDERS",
    separators: true
  }));
}
export const remindersCommand = Object.freeze({
  data: Object.freeze({
    name: "reminders",
    description: "Set private reminders for Avero commands.",
    options: [
      { type: 1, name: "list", description: "View your active reminders." },
      { type: 1, name: "set", description: "Set or update a daily command reminder.", options: [
        { type: 3, name: "command", description: "Which command should Avero remind you about?", required: true, choices: commandChoices },
        { type: 3, name: "time", description: "Local time in 24-hour HH:MM format.", required: true },
        { type: 4, name: "utc_offset", description: "Your UTC offset in minutes (e.g. 120 for UTC+2).", required: false, min_value: -720, max_value: 840 }
      ]},
      { type: 1, name: "remove", description: "Remove a command reminder.", options: [
        { type: 3, name: "command", description: "Reminder to remove.", required: true, choices: commandChoices }
      ]}
    ]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Reminders command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Set up command reminders inside a server first.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (!interaction.deferred && !interaction.replied) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const action = interaction.options.getSubcommand();
    let notice = "";
    if (action === "set") {
      const command = interaction.options.getString("command", true);
      const minute = parseReminderTime(interaction.options.getString("time", true));
      const offset = interaction.options.getInteger("utc_offset") ?? 0;
      await setCommandReminder(prisma, interaction.guildId, interaction.user.id, command, minute, offset);
      notice = "Daily reminder saved for **/" + command + "** at **" + formatReminderTime(minute) + "** (UTC offset " + (offset >= 0 ? "+" : "") + offset + " minutes). Avero will DM you at that time.";
    } else if (action === "remove") {
      const command = interaction.options.getString("command", true);
      const removed = await removeCommandReminder(prisma, interaction.guildId, interaction.user.id, command);
      notice = removed.count ? "Removed your **/" + command + "** reminder." : "You didn't have a reminder for **/" + command + "**.";
    }
    const rows = await listCommandReminders(prisma, interaction.guildId, interaction.user.id);
    await interaction.editReply(reminderPanel(rows, notice));
  }
});
