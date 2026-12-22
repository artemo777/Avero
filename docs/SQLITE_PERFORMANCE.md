# SQLite performance and deployment notes

Avero configures SQLite when the application starts:

- WAL journaling improves reader/writer concurrency while preserving SQLite's single-writer model.
- A 15-second busy timeout lets a connection wait briefly for another writer instead of failing immediately.
- synchronous=NORMAL is the recommended WAL balance for performance and durability.

These settings are applied automatically by both the Discord bot and health-server entrypoints. They do not create tables, run migrations, or delete application data.

## eCloudserv checklist

1. Stop Avero before taking a filesystem-level backup. Keep a verified copy of the database file.
2. Deploy the code containing the SQLite startup configuration and restart Avero.
3. Keep the database on persistent local storage. SQLite WAL relies on its -wal and -shm sidecar files while the database is open; do not delete, move, or separately back up those files while Avero is running.
4. Check startup logs for [Avero DB] SQLite WAL mode enabled. If WAL cannot be enabled, the logs will warn and the busy timeout will still be configured.
5. Watch for recurring Prisma socket timeouts. WAL and the busy timeout reduce contention but cannot compensate for a slow, full, or unreliable disk or unlimited write volume.

Do not run db:sync:sqlite, delete the database, or change AVERO_DB_PROVIDER as part of this fix. No production database migration is required.
## High-activity leaderboard writes

The live leaderboard now groups chat events into short batches and combines each member's daily/weekly counter increments. Receipt insertion and counter updates remain in one transaction, and existing receipts are checked before counters change so duplicate Discord events are not counted twice. The in-memory chat queue is flushed during graceful shutdown; if the database remains unavailable, logs warn that some queued analytics could not be saved. If the queue reaches its safety limit, chat leaderboard events are temporarily dropped rather than allowing unbounded memory growth.

Active voice sessions are settled in chunks of up to 100 members per transaction instead of opening a separate transaction for every member on each refresh. Voice state changes are serialized with the matching member's batch so a channel move or disconnect is not overwritten by a stale refresh.

These changes reduce transaction overhead; they do not remove SQLite's single-writer limit. For a server with sustained high chat and voice activity, PostgreSQL is the recommended long-term database because it supports concurrent writers. Switching providers is a separate planned operation and must not be done by changing environment variables alone.
