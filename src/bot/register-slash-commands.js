import { REST, Routes } from "discord.js";
import { findGuildCommandDuplicates, getCommandDefinitions } from "./command-registry.js";
import { requireApplicationId } from "./config.js";

export async function registerSlashCommands({ config, commands, rest, routes = Routes, logger }) {
  if (!config || typeof config.token !== "string" || !config.token.trim()) {
    throw new Error("DISCORD_TOKEN is required to register global slash commands.");
  }

  const clientId = requireApplicationId(config);
  const api = rest ?? new REST({ version: "10" }).setToken(config.token);
  const body = getCommandDefinitions(commands);

  const registered = await api.put(routes.applicationCommands(clientId), { body });
  const registeredCount = Array.isArray(registered) ? registered.length : body.length;
  if (registeredCount !== body.length) {
    throw new Error(
      "Discord registered " + registeredCount + " of " + body.length +
      " expected global slash commands. Check the command payload and application."
    );
  }
  logger?.ok?.("Registered", registeredCount, "global slash commands");

  let legacyDuplicatesRemoved = 0;
  if (config.guildId) {
    const legacyGuildCommands = await api.get(routes.applicationGuildCommands(clientId, config.guildId));
    const duplicates = findGuildCommandDuplicates(body, legacyGuildCommands);
    for (const command of duplicates) {
      await api.delete(routes.applicationGuildCommand(clientId, config.guildId, command.id));
    }
    legacyDuplicatesRemoved = duplicates.length;
    logger?.info?.("Removed", legacyDuplicatesRemoved, "legacy guild-command duplicates");
  } else {
    logger?.info?.("Guild-scoped cleanup skipped (DISCORD_GUILD_ID unset)");
  }

  return { registeredCount, legacyDuplicatesRemoved };
}
