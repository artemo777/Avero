# Avero

A Node.js Discord bot with a shared AveroUI toolkit for consistent, polished Discord responses.

Avero can operate in any Discord server where it is installed and has the required permissions. All slash commands are registered globally. Wallets, inventory, cosmetics, career, titles, cooldowns, reputation and game history are global or server-scoped according to each feature.

## Requirements

- Node.js 22 or newer (the CI matrix verifies Node.js 22 and 24)
- npm
- A Discord application and bot token from the Discord Developer Portal
- PostgreSQL for persistent member and currency data

## Setup

1. Clone the repository and enter the project directory.
2. Copy the example environment file and fill in the Discord application values and PostgreSQL connection string:

   ```sh
   cp .env.example .env
   ```

3. Install dependencies and generate the Prisma client:

   ```sh
   npm install
   npm run db:generate
   ```

4. Apply database migrations to the configured development/test PostgreSQL database:

   ```sh
   npm run db:migrate:deploy
   ```

5. Start the Discord bot:

   ```sh
   npm run bot
   ```

   **Slash commands are now registered automatically on every bot startup.** Avero publishes the complete command catalogue from `src/bot/commands/index.js` to Discord globally before connecting the gateway, and logs the count confirmed by Discord. If registration fails, the bot stops with an error instead of starting with stale commands. Global updates can take a little time to appear in Discord.

   For eCloudserv (or another Node host), set the service startup command to `npm run bot`. Do **not** use `npm start` for the bot: `npm start` launches only Avero's separate HTTP health server.

   Manual registration is still available when needed:

   ```sh
   npm run register:commands
   ```

   This replaces the application's global slash-command set. If the app has old server-scoped copies, set the optional `DISCORD_GUILD_ID` to one affected server before registration; the script removes only same-named legacy copies from that server. It does not register server-scoped commands.

The bot needs `DISCORD_TOKEN` and `DISCORD_CLIENT_ID`. Database features need `DATABASE_URL`. Never commit real credentials or your local `.env` file. Always verify that `DATABASE_URL` points to a development/test database before applying migrations.

## Natural-language prefix and AI assistant

Members can use `avero` as a message prefix as well as the existing slash commands:

- `avero help` — run the regular help command.
- `avero balance` — run the matching Avero command.
- `avero profile @member` — pass command options as positional arguments.
- `avero` followed by a question — ask the Gemini-powered Avero assistant for command guidance.

Prefix commands are routed to the same command implementations as slash commands, with the same server feature switches and command-level permission checks. Arguments are positional; quote multi-word values, for example `avero profile bio "Hello there"`. Commands requiring interactive Discord-only inputs or complex option types may still need their slash-command form.

To enable AI answers, create a Gemini API key in Google AI Studio and set `GEMINI_API_KEY` in the bot's environment (never commit the key). The default model is `gemini-3.1-flash-lite`; `GEMINI_MODEL` can override it. If no key is configured, prefix command execution and `avero help` continue to work, while natural-language questions explain that AI setup is missing.

The assistant receives the member's question and Avero's public command catalogue. Do not send passwords, private member information, or sensitive server data through it. Gemini's free tier may use submitted content to improve Google's products; review Google's current API terms and pricing before enabling it for a public server.

## Included commands

- `/ping` — checks interaction and gateway latency.
- `/help` — groups the available commands by category.
- `/profile [member]` — combines wallet, per-game Arcade Mastery tiers, themed collection progress, and unlocked set titles.
- `/rep profile [member]` — view server reputation, with positive, negative, and net scores.
- `/rep give member type [reason]` — give positive or negative reputation; negative votes require a short reason.
- `/rep history [member]` — view the latest reputation activity.
- `+rep @member` / `-rep @member reason` — quick positive and negative prefix commands. Each member can give one reputation vote per 24 hours per server; self-votes and bot targets are blocked.
- `/achievements [member]` — tracks twelve global activity, game, coin, and collection milestones. No extra coin rewards are minted.
- `/leaderboard [category]` — global rankings for richest members, lifetime work shifts, games played, game wins, and achievements earned; switch categories and paginate from the panel.
- `/collections [member]` — view three themed collectible sets (Archive Protocol, Neon Circuit, Moonlit Relics), their matching expedition routes, completion progress, and cosmetic set titles.
- `/balance` — shows your global Avero coin balance.
- `/daily` — claims 100 coins once per 24-hour cooldown.
- `/contracts [claim]` — view four daily goals and claim each completed reward once; progress resets at 00:00 UTC. A new collectible found during `/scavenge` also counts toward the collector goal.
- `/work` — apply for a career, then earn its 70–150 coin salary plus promotions on one shared 60-minute shift cooldown. The `/work shift` command and wallet Work button use the same career system.
- `/scavenge [route]` — choose the Old Server Archive, Neon Plaza, or Moonlit Garden every 20 minutes for 25–55 coins and a route-specific collectible drop; duplicate finds grant a coin bonus. Leave the route blank for a random expedition.
- `/coinflip call` — call heads or tails for a free round; a win can earn 25 coins under the shared 10-minute game-reward cooldown. No wagers or entry fees.
- `/guess number` — guess a number from 1 to 5 to earn 25 coins on a win, with one 25-coin reward every 10 minutes to limit coin farming. Playing is free.
- `/rps choice` — play rock-paper-scissors for free. Wins, losses, and ties are tracked; wins can earn 25 coins, sharing the 10-minute game-reward cooldown with `/guess`, `/coinflip`, and `/vault`. No entry fees or wagers.
- `/vault [code]` — view the daily three-dial clues, then submit your solution. Clues are deterministic for each server and UTC date; each member gets one code submission per UTC day; a correct solve earns one 25-coin Vault reward when the shared 10-minute Guess/RPS/Coinflip cooldown is ready. Free play, no wagers.
- `/games` — open the button-driven quick-play hub for Guess, RPS, Coinflip, and the daily Vault.
- `/shop` — browse the full collectible catalogue in compact three-item pages, with original product artwork, ownership state, server emoji accents, and rotating weekly picks.
- `/buy item` — purchase a collectible once; purchases are saved and coins are deducted atomically.
- `/inventory` — browse your server collection with pagination, per-item detail panels, and collection milestones (First Find, Curator, Full Set); unowned collectibles can be unlocked directly from their detail view. Use `/collections` to track themed sets.

Currency is virtual and has no cash value. Each Discord user has one global wallet shared across all servers. Daily claims, work shifts, scavenge rewards, game rewards, and shop purchases use global cooldowns and are recorded in one global transaction ledger. Free games never deduct coins to enter. Shop purchases are virtual collectibles only, cannot be bought twice, and never allow a balance to go negative. Successful game, wallet, shop, and collection responses are public by default; private replies are reserved for invalid contexts and purchase/cooldown feedback.

## Profile customization roadmap

The collectible shop is the foundation for Avero profile customization. Member-owned profile data and equipment are global across servers. Members can equip one owned badge and one owned cosmetic as their profile frame; both selections persist across servers.

- **Profile cards:** evolve the compact `/profile` summary into a shareable card with avatar, coins, selected stats, badges, title, and bio.
- **Customization inventory:** badges and cosmetic profile frames can be bought and equipped independently. Further profile themes, color accents and title styles remain planned.
- **Free and premium-style unlocks:** some options will be free; others can be earned or bought with virtual coins. Any future donor, funder, voter, or server-booster perks should be granted from verified server/platform data, not self-declared text.
- **Rendering:** games and currency panels use a shared canvas-rendered hero graphic. Profile cards can reuse this renderer later; keep the first profile-card version static before considering animated backgrounds.
- **Server boundaries:** member balances, purchases, equipped cosmetics, careers, and titles are global across servers. Guild-specific settings and role configuration remain server-scoped.

Profile frames and badges are global member cosmetics. Open `/inventory`, select an owned badge or cosmetic, then use its Equip action. Only owned items can be equipped; the selected badge and frame are shown on `/profile`. Either selection can be removed from the same item detail panel.

## Reaction perks\n\nConfigure `/config` → **Reaction Perks** to assign a reaction emoji to a role or an individual member. Role perks apply to every member with that role; personal perks apply only to the selected member. Choose a built-in Unicode emoji, a server custom emoji, or paste any Unicode/shared custom emoji. You can add or edit multiple targets, remove individual targets, pause the feature globally, and exclude or re-allow specific text channels. Avero only reacts when the configured member sends a message that mentions another user, and duplicate emojis are added once.\n\n## Local SQLite persistence and safe cutover

Avero includes a separate SQLite Prisma schema and client. SQLite is intended to run locally on the bot host's **persistent disk**, not an ephemeral container filesystem. The PostgreSQL database remains the active source until a controlled data copy and verification have completed.

### Before switching production

1. **Keep the bot on PostgreSQL.** Leave `AVERO_DB_PROVIDER=postgresql` (the default) and do not point the running bot at a new empty SQLite file.
2. **Choose a persistent absolute path** on the host volume, for example `/home/container/data/avero.sqlite`. Confirm that this directory survives container reinstall/redeploy and has enough free disk space. Do not use `/tmp`, the project checkout, or an ephemeral working directory.
3. **Stop the Avero bot** to prevent writes during the final copy. Take an independent PostgreSQL backup/snapshot first.
4. Set `SQLITE_DATABASE_URL=file:/home/container/data/avero.sqlite` in the host environment (or local `.env`). The destination file must not already exist; the migration refuses to overwrite it.
5. With the bot still stopped and `DATABASE_URL` still pointing at PostgreSQL, run:
   ```sh
   npm install
   npm run db:migrate:sqlite
   ```
   The script creates the SQLite schema, copies every persisted model in a consistent PostgreSQL snapshot, and checks row counts, record checksums, and key aggregates. It exits unsuccessfully on a mismatch. Do not start Avero on a destination that did not complete all checks.
6. Only after a successful copy, set `AVERO_DB_PROVIDER=sqlite` and keep `SQLITE_DATABASE_URL` pointed at that same persistent file. Keep the PostgreSQL backup and source database intact.
7. Start Avero and verify the startup log reports `provider: sqlite` (the log prints a non-secret target fingerprint, not the file path). Smoke-test profiles, balances, daily rewards, work/careers, purchases, settings, autoresponder rules, reputation, and game sessions before considering cutover complete.

### Backups and rollback

Back up the SQLite database file regularly, and take a consistent backup while Avero is stopped (or use SQLite's supported online backup mechanism). Keep multiple dated backups off the host as well as on the persistent volume. Monitor free disk space.

The PostgreSQL source is **not** automatically synchronized after cutover. If you switch back to PostgreSQL after members have written new data to SQLite, those new writes will not exist in PostgreSQL. Stop the bot and reconcile/restore from a known backup before rollback; never switch providers casually or delete either database.

The migration command is intentionally explicit and refuses to overwrite an existing destination. It copies data; it does not delete or modify the PostgreSQL source.

## Persistence

Avero uses Prisma with PostgreSQL by default and supports a separate SQLite client for local persistence after the verified cutover above. `MemberProfile`, `CurrencyAccount`, `MemberJob`, and `MemberTitle` use a reserved global scope keyed by Discord user ID. `CurrencyAccount` stores the one global wallet and shared cooldown timestamps. `CurrencyTransaction` records the member's global history. `CurrencyPurchase` stores global collectible ownership. `DailyContractClaim` prevents daily contract and Vault rewards from being claimed more than once per member and UTC date. `GuildSettings` and `MoneyRequest` origin metadata remain guild-scoped. Database migrations must be applied explicitly to the intended database; they are not applied automatically. `MemberProfile`, `CurrencyAccount`, `MemberJob`, and `MemberTitle` use a reserved global scope keyed by Discord user ID. `CurrencyAccount` stores the one global wallet and shared cooldown timestamps. `CurrencyTransaction` records the member's global history. `CurrencyPurchase` stores global collectible ownership. `DailyContractClaim` prevents daily contract and Vault rewards from being claimed more than once per member and UTC date. `GuildSettings` and `MoneyRequest` origin metadata remain guild-scoped. Database migrations must be applied explicitly to the intended database; they are not applied automatically.

## Shared AveroUI assets

Reusable visual assets live in one place instead of being scattered through commands:

- `averoui/icons.js` — small text-safe glyphs used in Discord UI.
- `averoui/assets.js` — shared asset catalogue with IDs, intended uses, and source/licence notes for artwork. Import `ASSETS`, `getAsset(id)`, or `listAssets({ kind })`.
- `assets/icons/` — original Avero SVGs for the coin, rarity gems, brand mark, the full shop catalogue, with a distinct original SVG illustration for every collectible, and the chibi-professor mascot. Use `loadRegisteredAsset("coin")` or `loadAssetBuffer("icons/coin.svg")` from `averoui/asset-loader.js`; paths are restricted to this folder.
- `averoui/canvas.js` — generated artwork when a panel needs custom Avero-branded art rather than a static image.
- `averoui/render-asset.js` — converts registered SVG files to PNG buffers for Discord attachments.
- Economy UI consumes shared asset-symbol and rarity mappings in wallet, shop, item-detail, and inventory panels.

This is intentionally a version-controlled asset library, not a new database table: static icons and artwork don't need database storage. For third-party assets, record the source and licence before committing. Prefer original, deliberately designed Avero product artwork with restrained material finishes and a consistent visual language. No external files are downloaded at runtime.

## HTTP health server

The existing health-check server remains separate from the Discord bot:

```sh
npm start
```

It listens on port `3000` by default. Set `PORT` to change it; valid values are integers from 1 through 65535.

- `GET /health` — liveness check; returns JSON while the HTTP process is running.
- `GET /ready` — readiness check; verifies PostgreSQL with a lightweight query and returns `503` when the database is unavailable.
- Any other route — returns a JSON `404 Not Found` response.

The Test Avero GitHub Actions workflow runs the Node test suite on Node.js 22 and 24 against PostgreSQL 16 for pull requests and supported branch pushes. Stale runs are cancelled when a newer commit is queued, and maintainers can also start a run manually from GitHub Actions. The shop artwork is original, locally stored SVG product art; the bot renders it into Discord attachments at request time. Weekly picks rotate deterministically in UTC and do not change item IDs, prices, or ownership records.

## Shared AveroUI

Import shared helpers from `averoui/index.js`. The toolkit centralizes:

- A deep violet, teal, and slate color palette.
- Semantic server custom emojis where available, with Unicode glyph fallbacks.
- Components V2 panels with accent colors, text displays, and consistent separators.
- Discord timestamps, Markdown escaping, validated mentions, HTTPS links, and embed payload validation.

Use `createPanel({ eyebrow, title, description, sections, footer, accentColor })` for a consistent Components V2 layout. Send it using `flags: MessageFlags.IsComponentsV2` and `components: [panel]`. New commands should reuse AveroUI rather than inventing one-off styles.

## Advanced autoresponder

Server administrators can create rules with `/autoresponder add`, learn the setup with `/autoresponder guide`, inspect them with `/autoresponder list` and `/autoresponder logs`, edit/toggle/remove them, and preview responses with `/autoresponder test`. Rules support exact/contains/starts-with/ends-with matching, attachment and mention triggers, text/embed/reply/random/DM responses, placeholders, role/channel allowlists and denylists, priority, server and per-user cooldowns (new rules default to a 2-second server cooldown and 5-second per-user cooldown), stop-after-match, optional response deletion, and recent execution logs.

Enable the **Message Content Intent** for the Avero application in the Discord Developer Portal (Bot → Privileged Gateway Intents). Avero requests this intent at runtime so text triggers can be evaluated. The bot needs **Send Messages** in response channels and **Embed Links** for embed responses. DM responses depend on each member's privacy settings. Configure the feature from `/config` → **Autoresponder**.

Supported placeholders: `{user}`, `{username}`, `{user_id}`, `{server}`, `{server_id}`, `{channel}`, `{member_count}`, `{mention}`, and `{bot}`. Separate random response choices with `||`.



### Message milestones

Use /autoresponder milestones set to configure a celebration response at any 5,000-message step from 5,000 through 100,000. /autoresponder milestones list shows all 20 thresholds; toggle, remove, and test manage each response. Counts are per member per server, persisted in PostgreSQL, and announcements are posted in the channel where the member reaches the threshold with a mention. Supported placeholders: {user}, {mention}, {username}, {user_id}, {server}, {server_id}, {channel}, {count}, and {milestone}. Failed announcements remain pending and are retried on that member's next message.

## Tests

Run the dependency-free syntax check and the built-in Node.js test suite:

PostgreSQL integration tests are skipped unless `CURRENCY_TEST_DATABASE_URL` points to a dedicated disposable test database. Never point this variable at Avero's live bot database; the integration tests create and clean up test records.


```sh
npm run db:generate
npm run check
npm test
```

`npm run check` walks the JavaScript source, UI toolkit, and tests, then runs Node's parser check on every `.js` file. CI runs this check before the test suite on both supported Node.js versions.

## Project structure

```text
.
├── averoui/
├── prisma/
│   ├── migrations/
│   └── schema.prisma
├── src/
│   ├── db/
│   │   ├── currency-repository.js
│   │   └── member-repository.js
│   ├── bot/
│   │   ├── commands/
│   │   ├── command-registry.js
│   │   ├── economy-rules.js
│   │   ├── config.js
│   ├── bot.js
│   ├── register-commands.js
│   ├── app.js
│   └── server.js
└── test/
```

RPS is part of the free-play Duel Deck. Daily Contracts, The Vault, Coinflip, route-based expeditions, and achievements are implemented. See [the games and currency finish plan](docs/games-currency-roadmap.md) for current scope and remaining work.


## Gemini AI assistant

Members can ask general questions naturally with the Avero prefix, for example `avero what is 2+2?`. Avero adapts to the language of the latest message and can use saved, user-specific preferences when relevant.

Members can explicitly ask Avero to remember a preference or project detail (for example, `avero remember that I prefer Swedish`), ask what it remembers, or ask it to forget a saved item. Memories are stored in PostgreSQL per Discord user, are limited to 50 entries per user, and are not shared between members. Do not ask Avero to store passwords, API keys, tokens, precise addresses, or sensitive personal information.

Configure `GEMINI_API_KEY` in the bot environment. `GEMINI_MODEL` is optional and defaults to `gemini-3.1-flash-lite`.


## Discord formatting and AveroUI

AveroUI's Discord Markdown helpers, timestamp/link/mention rules, Components V2 guidance, and message design conventions are documented in [averoui/README.md](averoui/README.md). Use these shared helpers for new command and response UI rather than hand-building formatting strings.
