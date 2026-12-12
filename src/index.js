// eCloudServ's locked startup command routes .js files through ts-node --esm.
// Keep this entrypoint compatible with that command by forwarding to Avero's bot.
//
// During the PostgreSQL-to-SQLite cutover, maintenance mode keeps the container
// and health server online without connecting the Discord bot or accepting writes.
if (process.env.AVERO_MAINTENANCE_MODE === "true") {
  console.log("[Avero] Maintenance mode enabled; Discord bot is not starting.");
  await import("./server.js");
} else {
  await import("./bot.js");
}
