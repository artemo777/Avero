/**
 * Acknowledge a long-running component before database/settings work.
 * The proxy keeps existing handlers readable: reply() becomes an ephemeral
 * follow-up, update() edits the acknowledged component message, and repeated
 * deferUpdate() calls become harmless no-ops.
 */
export async function acknowledgeComponentUpdate(interaction) {
  if (!interaction || typeof interaction.deferUpdate !== "function") {
    throw new TypeError("A Discord component interaction is required.");
  }
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferUpdate();
  }
  return new Proxy(interaction, {
    get(target, property) {
      if (property === "reply") return (...args) => target.followUp(...args);
      if (property === "update") return (...args) => target.editReply(...args);
      if (property === "deferUpdate") {
        return async (...args) => {
          if (target.deferred || target.replied) return target;
          return target.deferUpdate(...args);
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}

/**
 * Acknowledge profile commands before settings lookups and make the command's
 * own deferReply call idempotent.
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
