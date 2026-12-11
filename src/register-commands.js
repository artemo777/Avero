import { commands } from "./bot/commands/index.js";
import { registerSlashCommands } from "./bot/register-slash-commands.js";
import { loadBotConfig } from "./bot/config.js";
import { installConsoleLogger, log } from "./bot/logger.js";

installConsoleLogger();
log.system("Slash-command registration starting");

let config;
try {
  config = loadBotConfig();
} catch (error) {
  console.error("Global slash-command registration configuration error: " + error.message);
  process.exit(1);
}

try {
  const result = await registerSlashCommands({ config, commands, logger: log });
  log.ok("Command registration complete:", result.registeredCount, "global commands");
  log.ok("Global command updates may take time to appear in Discord");
} catch (error) {
  const status = Number(error?.status ?? error?.httpStatus ?? 0);
  const discordCode = String(error?.code ?? error?.rawError?.code ?? "");
  console.error("Global slash-command registration failed.");
  if (status === 403 && discordCode === "50001") {
    console.error(
      "Discord returned 403 Missing Access. Verify that DISCORD_TOKEN and DISCORD_CLIENT_ID belong " +
      "to the same Discord application and that the application is active. Do not paste or commit your token."
    );
  } else if (status === 401) {
    console.error("Discord rejected the bot token (401). Check the local DISCORD_TOKEN; do not paste it here.");
  } else {
    console.error("Discord API status:", status || "unknown", "code:", discordCode || "unknown");
    console.error(error?.message ?? "Unknown registration error.");
  }
  process.exitCode = 1;
}
