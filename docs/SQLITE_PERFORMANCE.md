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