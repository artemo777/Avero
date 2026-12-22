import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { disconnectPrismaClient, initializeDatabase, getPrismaClient } from "./db/client.js";
import { installConsoleLogger, log } from "./bot/logger.js";

installConsoleLogger();
log.system("Health server starting");

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(`Configuration error: ${error.message}`);
  process.exit(1);
}

await initializeDatabase();

const server = createApp({
  prisma: getPrismaClient(),
  readinessCheck: async () => {
    const prisma = getPrismaClient();
    await prisma.$queryRaw`SELECT 1`;
  }
});

server.listen(config.port, "0.0.0.0", () => {
  log.ok("Health server listening", "port:" + config.port);
});

const SHUTDOWN_GRACE_PERIOD_MS = 10_000;
let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.system("Shutdown signal", signal);

  const forceCloseTimer = setTimeout(() => {
    console.error("HTTP shutdown grace period expired; closing remaining connections.");
    server.closeAllConnections();
  }, SHUTDOWN_GRACE_PERIOD_MS);
  forceCloseTimer.unref();

  server.close(async (error) => {
    clearTimeout(forceCloseTimer);

    if (error) {
      console.error("HTTP server shutdown failed:", error);
    }

    try {
      await disconnectPrismaClient();
    } catch (disconnectError) {
      console.error("Database disconnect failed:", disconnectError);
      process.exitCode = 1;
    }

    if (error) process.exitCode = 1;
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
