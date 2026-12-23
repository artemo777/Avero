import { createHash } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient as PostgresPrismaClient } from "../../generated/postgres-client/client.ts";
import { PrismaClient as SqlitePrismaClient } from "../../generated/sqlite-client/client.ts";

let prisma;
let prismaProvider;
let loggedDatabaseFingerprint = false;
let databaseInitialization;

export const SQLITE_BUSY_TIMEOUT_MS = 15_000;

export async function configureSqlitePragmas(prisma, logger = console) {
  const modeRows = await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL");
  const mode = String(modeRows?.[0]?.journal_mode ?? "").toLowerCase();
  if (mode !== "wal") {
    logger.warn?.("[Avero DB] SQLite could not enable WAL mode; current journal mode:", mode || "unknown");
  } else {
    logger.info?.("[Avero DB] SQLite WAL mode enabled");
  }

  // SQLite PRAGMA assignments return rows with the better-sqlite3 adapter.
  await prisma.$queryRawUnsafe("PRAGMA busy_timeout = " + SQLITE_BUSY_TIMEOUT_MS);
  await prisma.$queryRawUnsafe("PRAGMA synchronous = NORMAL");
}

export async function initializeDatabase(env = process.env, logger = console) {
  const client = getPrismaClient(env);
  if ((env.AVERO_DB_PROVIDER || "postgresql").trim().toLowerCase() !== "sqlite") return client;
  if (!databaseInitialization) {
    databaseInitialization = configureSqlitePragmas(client, logger).catch((error) => {
      databaseInitialization = undefined;
      throw error;
    });
  }
  await databaseInitialization;
  return client;
}

// Deliberately excludes credentials and never logs the database URL or local path.
export function getDatabaseTargetFingerprint(databaseUrl) {
  if (typeof databaseUrl !== "string" || !databaseUrl.trim()) {
    throw new TypeError("A database URL is required to identify the persistence target.");
  }
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new TypeError("Database URL must be a valid URL.");
  }

  let identity;
  if (parsed.protocol === "file:") {
    identity = ["sqlite", parsed.pathname];
  } else if (parsed.protocol === "postgres:" || parsed.protocol === "postgresql:") {
    identity = [
      parsed.hostname.toLowerCase(),
      parsed.port || "5432",
      parsed.pathname,
      parsed.searchParams.get("schema") || "public"
    ];
  } else {
    throw new TypeError("Unsupported database URL protocol.");
  }
  return createHash("sha256").update(identity.join("|")).digest("hex").slice(0, 12);
}

export function getPrismaClient(env = process.env) {
  const provider = (env.AVERO_DB_PROVIDER || "postgresql").trim().toLowerCase();
  if (provider !== "postgresql" && provider !== "sqlite") {
    throw new Error("AVERO_DB_PROVIDER must be either postgresql or sqlite.");
  }

  const databaseUrl = (provider === "sqlite" ? env.SQLITE_DATABASE_URL : env.DATABASE_URL)?.trim();
  if (!databaseUrl) {
    throw new Error(provider === "sqlite"
      ? "SQLITE_DATABASE_URL is required when AVERO_DB_PROVIDER=sqlite."
      : "DATABASE_URL is required to use Avero PostgreSQL persistence.");
  }

  if (prisma && prismaProvider !== provider) {
    throw new Error("Avero's database provider cannot be changed after the Prisma client has been initialized.");
  }

  if (!prisma) {
    if (provider === "sqlite") {
      prisma = new SqlitePrismaClient({
        adapter: new PrismaBetterSqlite3({ url: databaseUrl })
      });
    } else {
      prisma = new PostgresPrismaClient({
        adapter: new PrismaPg({ connectionString: databaseUrl })
      });
    }
    prismaProvider = provider;

    if (!loggedDatabaseFingerprint) {
      console.info("[Avero DB] provider:", provider, "| persistence target fingerprint:", getDatabaseTargetFingerprint(databaseUrl));
      loggedDatabaseFingerprint = true;
    }
  }

  return prisma;
}

export async function disconnectPrismaClient() {
  if (!prisma) return;

  const current = prisma;
  prisma = undefined;
  prismaProvider = undefined;
  databaseInitialization = undefined;
  await current.$disconnect();
}
