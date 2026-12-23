# SQLite production stability

SQLite is suitable for smaller deployments, but it has a single-writer model. WAL improves reader/writer concurrency; it does not make concurrent writes parallel. Busy timeouts, batching, and bounded retries reduce transient contention but cannot remove the single-writer limit.

## Production safeguards

1. Stop Avero cleanly before copying or restoring a SQLite database.
2. Take a verified backup while the application is stopped, or use SQLite's supported online backup mechanism.
3. Do not delete, rename, or copy only the main database file while Avero is running. WAL and shared-memory sidecars may contain committed or coordination state.
4. Test restores against a separate copy before relying on a backup.
5. Never run schema push, migrations, or data conversion against production until a backup and rollback plan have been reviewed.

## Interpreting common errors

- `Socket timeout`: Prisma's query engine did not receive a database response within its configured operation window. SQLite writer contention is one possible cause; disk latency, filesystem issues, and resource exhaustion must also be checked.
- `Transaction already closed`: an interactive transaction exceeded its timeout. Increasing the timeout alone can hide a hot-path design problem and hold SQLite's writer lock longer.
- Repeated voice-session failures alongside message-counter transactions indicate unrelated features competing for the same SQLite writer.

## Application safeguards

- Keep per-message operations out of interactive transactions unless atomic multi-row semantics are essential.
- Batch high-volume activity receipts and aggregate counter increments.
- Keep retries bounded and limited to transient failures.
- Make retries idempotent. For voice settlement, compare-and-set the session cursor in the same transaction as aggregate writes.
- Do not retry validation errors, missing-record errors, or arbitrary unique-constraint failures.
- Monitor queue depth, retry count, dropped-event count, query latency, and database/disk health. Never log connection strings or credentials.

## When PostgreSQL is appropriate

For a high-activity community, PostgreSQL is the recommended production target. SQLite's single-writer limit remains even with WAL and batching. Plan a PostgreSQL migration when write queues grow persistently, retries become frequent, or unrelated features regularly time out.

Rehearse migration on a copy: take a consistent backup, provision PostgreSQL, run migration tooling against a disposable copy, compare row counts and critical aggregates, exercise bot startup and non-currency features, schedule a maintenance window, stop writes, take a final backup, migrate, verify, then switch configuration. Keep a tested rollback path and retain the source SQLite database.

## Prisma major upgrades

Do not upgrade Prisma by changing only package versions. Review the migration guide, client generation, datasource configuration, adapter requirements for every provider, migration commands, and generated-client imports. Validate both database schemas and run the complete CI suite before release.
