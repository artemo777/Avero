# SQLite production stability

Avero supports SQLite for small deployments, but SQLite has a single-writer model. WAL improves reader/writer concurrency; it does not make concurrent writes parallel. Busy timeouts and application retries reduce transient contention, but they do not turn SQLite into a high-write-throughput database.

## Before changing production

1. Stop the bot cleanly before copying or restoring a SQLite database.
2. Take a verified backup of the database file while the application is stopped, or use SQLite's supported online backup mechanism.
3. Preserve the database as a unit. Do not delete, rename, or copy only the main database file while the process is active; WAL and shared-memory sidecars may contain committed or coordination state.
4. Test restores against a separate copy before relying on a backup.
5. Never run schema push, migrations, or data conversion against production until the backup and rollback plan have been reviewed.

## Reading the common errors

- `Socket timeout`: Prisma's query engine did not receive a database response within its configured operation window. Under SQLite load, a common cause is writer contention, but disk latency, filesystem issues, and resource exhaustion must also be checked.
- `Transaction already closed`: an interactive transaction exceeded its timeout. Increasing the timeout alone can hide a hot-path design problem and hold SQLite's writer lock longer.
- Repeated voice-session create/update failures alongside message-counter transactions indicate that unrelated features are competing for the same SQLite writer.

## Application safeguards

- Keep per-message operations out of interactive transactions unless atomic multi-row semantics are essential.
- Batch high-volume activity receipts and aggregate counter increments.
- Make retries bounded and limited to transient failures.
- Before retrying a transaction after an ambiguous timeout, make the operation idempotent (for example, compare-and-set a session cursor in the same transaction as the aggregate writes).
- Do not retry validation errors, missing-record errors, or arbitrary unique-constraint failures.
- Monitor queue depth, retry count, dropped-event count, query latency, and database file/disk health. Log identifiers and error codes, never connection strings or credentials.

## When to move to PostgreSQL

For a high-activity community, PostgreSQL is the recommended production target. SQLite's single-writer limit remains even with WAL and batching. Plan a PostgreSQL move when write queues grow persistently, retries become frequent, or unrelated features regularly time out.

Migration must be rehearsed on a copy:
1. Take a consistent backup.
2. Provision PostgreSQL and verify network access and connection limits.
3. Run the repository's migration tooling against a disposable copy.
4. Compare row counts and critical aggregates across both databases.
5. Exercise bot startup, command flows, autoresponders, voice tracking, and leaderboard refreshes.
6. Schedule a maintenance window, stop writes, take a final backup, migrate, verify, then switch the application configuration.
7. Keep a tested rollback path. Do not delete the source SQLite database.

## Prisma upgrade policy

Do not upgrade Prisma major versions by changing only package versions. Review Prisma's migration guide, client generation, datasource configuration, adapter requirements for every provider, migration commands, and generated-client imports. Validate both PostgreSQL and SQLite schemas and run the complete CI suite before release.
