import "dotenv/config";
import { defineConfig } from "prisma/config";

// Prisma CLI uses DATABASE_URL for the selected schema. SQLite helper scripts
// override it with SQLITE_DATABASE_URL for schema-specific validation and pushes.
// A localhost fallback prevents CLI commands without a configured URL from
// guessing at a production database target.
export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: process.env.DATABASE_URL || "postgresql://localhost:5432/avero?schema=public"
  }
});
