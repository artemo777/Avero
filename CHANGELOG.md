# Changelog

All notable changes to Avero are documented here.

## [1.0.10-rc.1] — 2026-12-22

> Release candidate. The final `v1.0.10` release is gated on the Prisma ORM 7 migration and a reproducible dependency lockfile.

### Fixed

- Hardened Discord Components V2 interaction updates so legacy message fields are not edited into V2 messages.
- Fixed Discord User Select handling in configuration flows by reading the selected user from the interaction's users collection.
- Fixed Creator Boost channel permission diagnostics to evaluate Avero's actual guild member and report only effective permissions missing in the selected channel.
- Applied the same effective-permission check to live leaderboard channel configuration.
- Improved configuration error messages and guild-name fallbacks.
- Resolved bot-member lookup consistently in creator publishing and channel permission checks.

### Security and multi-server reliability

- Isolated custom emoji registries by guild so one server's custom emoji IDs are never selected for another server.
- Refresh per-guild emoji registries on guild join and emoji updates, and clear them when Avero leaves a guild.
- Restricted global economy inspection and inventory adjustments to the Avero application owner.
- Limited emoji cleanup to Avero-prefixed emoji names; unrelated server emojis are left untouched.
- Disabled third-party Flaticon GIF uploads by default until redistribution rights are confirmed.
- Restricted global slash-command contexts to guilds.
- Added the Guild Invites gateway intent and invite create/delete cache updates when optional Creator Boost invite attribution is enabled.

### Database and runtime

- Retained SQLite WAL mode, busy timeout, bounded retries, and batched live-activity writes from the preceding stability work.
- No Prisma schema changes or production database migrations are included in this release candidate.

### Validation

- Added regression coverage for Components V2 updates, User Select menus, effective channel permissions, per-guild emoji isolation, invite cache events, and guild-only command registration.
- CI is required to pass on the supported Node.js matrix before this candidate can be considered release-ready.

### Release gates

- **Prisma ORM 6.19.0 is unsupported.** Prisma's support policy ended Prisma 6 maintenance on 2026-11-19. Upgrade Avero to maintained Prisma ORM 7, including both PostgreSQL and SQLite driver adapters, before publishing the stable release.
- **No npm lockfile is currently committed.** Add and verify a lockfile so CI and production installs resolve the same dependency tree.

---

## Previous history

Earlier stability work includes SQLite WAL configuration and startup fixes, high-activity leaderboard batching and retries, autoresponder targeting improvements, Creator Boost feature work, and Discord Components V2 fixes. See the merged pull requests in the repository history for their individual implementation details.
