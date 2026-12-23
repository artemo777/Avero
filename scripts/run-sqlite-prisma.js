import { spawnSync } from "node:child_process";

const command = process.argv[2];
const prismaCommands = {
  validate: ["validate", "--schema", "prisma/schema.sqlite.prisma"],
  generate: ["generate", "--schema", "prisma/schema.sqlite.prisma"],
  push: ["db", "push", "--schema", "prisma/schema.sqlite.prisma"]
};
if (!Object.hasOwn(prismaCommands, command)) {
  console.error("Usage: node scripts/run-sqlite-prisma.js <validate|generate|push>");
  process.exit(2);
}
const databaseUrl = process.env.SQLITE_DATABASE_URL?.trim();
if (command !== "generate" && !databaseUrl?.startsWith("file:")) {
  console.error("SQLITE_DATABASE_URL must be set to a Prisma SQLite file URL.");
  process.exit(1);
}
const result = spawnSync("npx", ["prisma", ...prismaCommands[command]], {
  env: {
    ...process.env,
    DATABASE_URL: databaseUrl || (command === "generate" ? "file:./.prisma-generate.sqlite" : process.env.DATABASE_URL)
  },
  stdio: "inherit"
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
