# SQLite migration plan (safe staged migration)

## Status
This branch is migration-only. The live `main` branch and current PostgreSQL deployment are unchanged. This plan is not a completed migration and does not authorize switching the bot to a new/empty database.

## Why a direct provider switch is unsafe
The current Prisma schema uses PostgreSQL-specific array columns (`String[]`), PostgreSQL `VarChar` annotations, and a `Json` session payload. The game-session repository also issues a PostgreSQL advisory-lock SQL query. SQLite does not support that query or Prisma's PostgreSQL array column type. A new SQLite file would be a separate database and could contain none of the existing economy/profile records.

## Implemented staging tools (not yet production-approved)
- `prisma/schema.sqlite.prisma` is a separate SQLite schema/client target. It maps PostgreSQL string arrays to JSON fields and retains game-session JSON and profile binary data.
- `npm run db:validate:sqlite` validates that schema.
- `npm run db:generate:sqlite` generates its isolated client.
- `scripts/migrate-postgres-to-sqlite.js` copies all 22 current Prisma models from PostgreSQL into a brand-new SQLite file. It requires `--confirm`, requires an absolute persistent-volume file path, reserves the destination with exclusive file creation, and refuses to overwrite an existing destination.
- The copy utility preserves dates and byte arrays, checks row counts for every model, and compares wallet balance/gem totals, transaction amount totals, profile counts and game-session counts. A mismatch stops the process. A failed/incomplete destination is left in place for inspection and is never automatically treated as usable.
- `npm run db:migrate:sqlite` generates both clients and invokes the guarded copy utility. It is an operator-run staging command, not part of bot startup or deployment.

These tools have been committed but still require CI validation and a disposable-database rehearsal. The exporter now verifies every copied batch with canonical SHA-256 record checksums, in addition to table counts and selected aggregates. CI also runs an end-to-end fixture covering binary profile data, JSON arrays, game payloads, timestamps, wallet balances and ledger records. Live-host backup, persistent-volume and rollback rehearsals remain required before cutover.

## Required conversion work
1. Keep the current PostgreSQL schema/client as a read-only source for export.
2. Create a separate SQLite schema/client, with arrays represented in a documented JSON-string encoding and game payload serialized consistently. Do not change the live client until adapter code and tests pass.
3. Remove PostgreSQL-specific raw SQL from runtime code and design SQLite-safe transaction/concurrency behavior. Verify reward settlement and request/economy paths for race conditions.
4. Add a migration utility that reads from PostgreSQL and writes to a newly-created SQLite staging file. It must refuse to overwrite an existing file by default, require explicit confirmation for replacement, and never mutate the source database.
5. Export every model in the schema, preserving IDs, timestamps, binary profile banner data, and relationships/unique-key semantics. For array and JSON fields, encode and decode consistently.
6. Produce an audit report with per-table source/destination counts and validation of key aggregates (balances, gem balances, purchases, transaction totals, profile records, and active sessions). Stop on mismatch.
7. Run tests against a disposable SQLite file, covering economy transfer/reward transaction behavior, profile customization, autoresponder arrays, reaction settings, memory, game sessions and health readiness.
8. Configure the host's persistent-volume path and backups before any cutover. SQLite must not be stored in a temporary/container filesystem.
9. Cut over only after a verified backup and import, and with a tested rollback path. Keep PostgreSQL and its backup intact until the new deployment is verified.

## Runtime provider selection
The bot remains PostgreSQL-backed by default. The opt-in SQLite runtime client is selected only when:
- `AVERO_DB_PROVIDER=sqlite`
- `SQLITE_DATABASE_URL=file:/absolute/path/on/persistent-volume/avero.sqlite`
- The separate SQLite Prisma client has been generated with `npm run db:generate:sqlite`.

When `AVERO_DB_PROVIDER` is absent, Avero continues using the existing `DATABASE_URL` PostgreSQL client. Do not set the provider to SQLite until the destination has been populated and verified. Both the bot and health-server processes must receive the same provider and SQLite URL, and both must have access to the same persistent file volume.

The game-session repository skips PostgreSQL advisory-lock SQL only in explicit SQLite mode. It serializes same-process session creation with a keyed lock; this assumes the documented single-bot-instance deployment. Do not run multiple bot instances against this SQLite file.

## Cutover checklist
- [ ] Separate SQLite schema/client generated and tested
- [ ] Adapter/serialization code tested
- [ ] PostgreSQL advisory-lock usage eliminated or replaced with portable logic
- [ ] Export/import tested on a disposable source and destination
- [ ] All table counts and key aggregates match
- [ ] Full test suite passes
- [ ] Persistent storage and backup verified on host
- [ ] Rollback documented and tested
- [ ] Explicit operator approval for cutover

## Non-goals
This staged work must not delete PostgreSQL records, drop tables, modify production credentials, or change the live deployment's database target automatically.
