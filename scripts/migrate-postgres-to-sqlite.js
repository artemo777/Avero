import { mkdir, open, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient as PostgresClient } from "../generated/postgres-client/client.ts";
import { PrismaClient as SqliteClient } from "../generated/sqlite-client/client.ts";

const MODELS = [
  "memberProfile",
  "currencyAccount",
  "currencyTransaction",
  "currencyPurchase",
  "dailyContractClaim",
  "guildSettings",
  "autoReactionSetting",
  "autoReactionRolePerk",
  "autoResponseRule",
  "autoResponseCooldown",
  "autoResponseLog",
  "memberMessageCounter",
  "autoResponseMilestone",
  "memberMessageMilestoneAward",
  "memberTitle",
  "memberJob",
  "moneyRequest",
  "reputationVote",
  "reputationCooldown",
  "adminEconomyAudit",
  "aiMemory",
  "gameSession",
  "activityBoardSetting",
  "activityStat",
  "activityMessageReceipt",
  "activityVoiceSession",
  "activityRewardClaim",
  "pet",
  "petInventory",
  "petTaskClaim",
  "commandReminder"
];

const BATCH_SIZE = 20;
const ORDER_BY = { guildSettings: { guildId: "asc" }, autoReactionSetting: { guildId: "asc" }, activityBoardSetting: { guildId: "asc" }, activityMessageReceipt: { messageId: "asc" } };
const args = new Set(process.argv.slice(2));
const hasConfirm = args.has("--confirm");

function fail(message) {
  console.error("[SQLite migration] " + message);
  process.exitCode = 1;
}

function canonicalize(value) {
  if (value instanceof Date) return { $type: "Date", value: value.toISOString() };
  if (value instanceof Uint8Array) return { $type: "Bytes", value: Buffer.from(value).toString("base64") };
  if (typeof value === "bigint") return { $type: "BigInt", value: value.toString() };
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

function recordDigest(rows) {
  const hash = createHash("sha256");
  for (const row of rows) hash.update(JSON.stringify(canonicalize(row)) + "\n");
  return hash.digest("hex");
}

const PRIMARY_KEYS = {
  guildSettings: "guildId",
  autoReactionSetting: "guildId",
  activityBoardSetting: "guildId",
  activityMessageReceipt: "messageId"
};

function sqliteFilePath(databaseUrl) {
  if (typeof databaseUrl !== "string" || !databaseUrl.startsWith("file:")) {
    throw new Error("SQLITE_DATABASE_URL must be a Prisma SQLite file URL (file:/absolute/path/database.sqlite).");
  }
  const rawPath = databaseUrl.slice("file:".length).split("?")[0];
  if (!rawPath || rawPath === ":memory:") throw new Error("A persistent SQLite file path is required; in-memory databases are not supported.");
  if (!path.isAbsolute(rawPath)) throw new Error("Use an absolute SQLite path on the host's persistent volume.");
  return path.normalize(rawPath);
}

async function main() {
  if (!hasConfirm) {
    throw new Error("Refusing to run without --confirm. This copies production data into a NEW SQLite file and may take time.");
  }
  const sourceUrl = process.env.DATABASE_URL?.trim();
  const targetUrl = process.env.SQLITE_DATABASE_URL?.trim();
  if (!sourceUrl) throw new Error("DATABASE_URL (PostgreSQL source) is required.");
  if (!targetUrl) throw new Error("SQLITE_DATABASE_URL (new SQLite destination) is required.");
  const targetPath = sqliteFilePath(targetUrl);

  // Ensure the parent directory exists before reserving the new database file.
  await mkdir(path.dirname(targetPath), { recursive: true });

  try {
    await stat(targetPath);
    throw new Error("Destination already exists; refusing to overwrite it: " + targetPath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  // Exclusive creation closes the race between the existence check and another process.
  const reservation = await open(targetPath, "wx");
  await reservation.close();

  // Initialize tables only in the newly reserved SQLite destination. Override
  // DATABASE_URL for this child process so the PostgreSQL source URL is never used.
  const schemaPush = spawnSync("npx", [
    "prisma", "db", "push", "--schema", "prisma/schema.sqlite.prisma", "--skip-generate"
  ], {
    env: { ...process.env, DATABASE_URL: targetUrl },
    stdio: "inherit"
  });
  if (schemaPush.error) throw schemaPush.error;
  if (schemaPush.status !== 0) {
    throw new Error("SQLite schema initialization failed; the reserved destination was left untouched for inspection.");
  }

  const source = new PostgresClient({ adapter: new PrismaPg({ connectionString: sourceUrl }) });
  const destination = new SqliteClient({ adapter: new PrismaBetterSqlite3({ url: targetUrl }) });
  const report = {};

  try {
    await destination.$connect();
    await source.$connect();

    // One PostgreSQL RepeatableRead snapshot prevents concurrent bot writes from
    // producing a mixed-time export or false count mismatches.
    const aggregates = await source.$transaction(async (snapshot) => {
      for (const model of MODELS) {
        const from = snapshot[model];
        const to = destination[model];
        if (!from || !to) throw new Error("Missing Prisma model delegate: " + model);

        const sourceCount = await from.count();
        let copied = 0;
        for (let skip = 0; skip < sourceCount; skip += BATCH_SIZE) {
          const rows = await from.findMany({
            skip,
            take: BATCH_SIZE,
            orderBy: ORDER_BY[model] || { id: "asc" }
          });
          if (rows.length) {
            // Compare each copied batch, not just table counts, so a conversion
            // mismatch in JSON, arrays, dates or binary profile data stops the copy.
            const primaryKey = PRIMARY_KEYS[model] || "id";
            const keys = rows.map((row) => row[primaryKey]);
            await to.createMany({ data: rows });
            const copiedRows = await to.findMany({
              where: { [primaryKey]: { in: keys } },
              orderBy: { [primaryKey]: "asc" }
            });
            if (copiedRows.length !== rows.length || recordDigest(rows) !== recordDigest(copiedRows)) {
              throw new Error("Record checksum mismatch for " + model + "; destination is incomplete and must not be used.");
            }
            copied += rows.length;
          }
        }

        const destinationCount = await to.count();
        report[model] = { source: sourceCount, copied, destination: destinationCount };
        console.info("[SQLite migration] " + model + ": " + copied + "/" + sourceCount);

        if (copied !== sourceCount || destinationCount !== sourceCount) {
          throw new Error("Row-count mismatch for " + model + "; destination is incomplete and must not be used.");
        }
      }

      const aggregateChecks = [
        ["currencyAccount", { _sum: { balance: true, gemBalance: true } }],
        ["currencyTransaction", { _sum: { amount: true } }],
        ["currencyPurchase", { _count: { _all: true } }],
        ["memberProfile", { _count: { _all: true } }],
        ["gameSession", { _count: { _all: true } }]
      ];
      const validated = {};
      for (const [model, selection] of aggregateChecks) {
        const sourceValue = await snapshot[model].aggregate(selection);
        const destinationValue = await destination[model].aggregate(selection);
        const normalize = (value) => JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item);
        if (normalize(sourceValue) !== normalize(destinationValue)) {
          throw new Error("Aggregate validation mismatch for " + model + "; destination must not be used.");
        }
        validated[model] = sourceValue;
      }
      return validated;
    }, { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 1800000 });

    console.info("[SQLite migration] All model row counts match.");
    console.info(JSON.stringify({ tables: report, validatedAggregates: aggregates }, null, 2));
    console.info("[SQLite migration] Source PostgreSQL database was only read. Keep it and its backups until cutover is verified.");
  } finally {
    await Promise.allSettled([source.$disconnect(), destination.$disconnect()]);
  }
}

main().catch(fail);
