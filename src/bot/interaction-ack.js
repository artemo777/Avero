/**
 * Acknowledge a long-running game component before any SQLite/settings work.
 * The proxy keeps existing handlers readable: reply() becomes an ephemeral
 * follow-up and update() edits the already-acknowledged component message.
 */
export async function acknowledgeComponentUpdate(interaction) {
  if (!interaction || typeof interaction.deferUpdate !== "function") {
    throw new TypeError("A Discord component interaction is required.");
  }
  await interaction.deferUpdate();
  return new Proxy(interaction, {
    get(target, property) {
      if (property === "reply") return (...args) => target.followUp(...args);
      if (property === "update") return (...args) => target.editReply(...args);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}

/**
 * Acknowledge the two profile commands before the dispatcher performs SQLite
 * settings lookups. Preserve their existing response formats and make the
 * command's own deferReply call idempotent.
 */
export async function acknowledgeProfileCommand(interaction, flags) {
  if (!interaction || typeof interaction.deferReply !== "function") {
    throw new TypeError("A Discord chat-input interaction is required.");
  }
  await interaction.deferReply({ flags });
  return new Proxy(interaction, {
    get(target, property) {
      if (property === "deferReply") return async () => target;
      if (property === "reply") return (...args) => target.editReply(...args);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}
