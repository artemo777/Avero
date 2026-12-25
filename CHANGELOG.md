# Changelog

All notable changes to Avero are documented here.

## [1.0.11] - 2026-12-25

### Added
- Added a server-scoped intro editor to `/config`.
- Server administrators and staff with `/config` access can customize the intro heading, description, and up to two HTTPS link buttons.
- The customized Components V2 intro is shown when a member explicitly mentions Avero.

### Improved
- Added validation for intro copy, button labels, button count, and HTTPS destinations.
- Kept intro settings isolated per Discord server.

### Database
- Added the PostgreSQL migration for `GuildSettings.introSettings`.
- Updated the SQLite Prisma schema; SQLite deployments apply schema changes through the existing database sync workflow.

### Notes
- No production database migration or bot restart is performed by this release branch.
- Release publication is pending CI verification and merge.
