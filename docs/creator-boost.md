# Avero Creator Boost setup

Creator Boost is server-scoped. The application, application-status, withdrawal, manual submission, private dashboard, leaderboard, privacy controls and official platform connections are available to creators. Connected accounts add automatic upload monitoring and platform metrics.

## Discord bot requirements

- Enable the **Server Members Intent** for the bot in the Discord Developer Portal, then set `CREATOR_INVITE_ATTRIBUTION_ENABLED=true` in the bot service environment. Avero subscribes to `GuildMemberAdd` to attribute joins. The intent remains off by default so an unconfigured deployment does not fail to connect.
- Give Avero **Manage Server** if invite attribution is required. Discord only exposes the server invite list to members with the required invite-management permission.
- Give Avero View Channel, Send Messages and Embed Links in the configured showcase channel.
- Keep the private application channel hidden from `@everyone`.
- Put Avero's highest role above every role configured as a Creator Boost milestone reward.

Invite tracking is opt-in at the bot deployment level and can be disabled by each creator with `/creator privacy`. Invite attribution is deliberately conservative: Avero attributes a join only when exactly one invite's use count increased. If multiple invite counts change, invite access is unavailable, or the invite cannot identify an inviter, the join is left unattributed rather than guessed. Vanity invite joins are not attributed.

## Application follow-up conversations

Pending application review cards include **Ask questions**. A reviewer can open a private staff-only thread from the configured application channel. Staff messages in that thread are sent to the applicant by Discord DM; applicant replies sent as ordinary DM text or through the **Reply to staff** button are relayed back into the private thread. The applicant is never added to the staff thread.

- The application channel must be a standard Discord server text channel, hidden from `@everyone`.
- Avero needs View Channel, Send Messages, Create Private Threads, Send Messages in Threads, and Manage Threads in that channel.
- Only configured Creator Boost reviewer roles or members with Manage Server can start or close conversations and send messages to applicants.
- The applicant must allow DMs from the server. If Discord blocks the DM, Avero reports that the conversation could not be started.
- Private threads auto-archive after inactivity. An applicant DM reply reopens the thread automatically. Staff can close the conversation with the thread's **Close conversation** control.
- If an applicant has multiple open Creator Boost conversations, they should use the **Reply to staff** button in the relevant DM to select the correct application.

Avero stores the conversation thread ID, open/closed state, and timestamps in its database so replies can be routed. It does not write the conversation text to the Avero database; messages are relayed between Discord DMs and the private server thread. Discord stores the messages on its own platform.

The bot client subscribes to the non-privileged Direct Messages gateway intent and the Channel partial so it can receive applicant DM messages. The existing Message Content intent is used to read text replies.

## Creator analytics, leaderboard and rewards

- `/creator dashboard` shows a creator's approved status, submitted videos, platform split, attributed joins, available platform metrics, earned rewards and milestone progress.
- `/creator leaderboard` ranks server members by submitted videos, attributed joins or platform views.
Staff manage Creator Boost from `/config` → **Creator Boost**. The panel includes a server overview, milestone creation and pause/resume controls, role rewards, and reward revocation. These controls require Administrator permission or a staff role explicitly granted `/config` access in Roles & Permissions. Unspent coins are reversed through the currency ledger; already-spent coins cannot be recovered automatically, and role removal is retried if Discord permissions are temporarily unavailable.

Milestone grants are recorded with a unique server/member/milestone key. Coin awards are written to the Avero currency ledger in the same database transaction. Role delivery is retried when the creator next triggers a Creator Boost event or opens their dashboard if Discord permissions temporarily prevent the role assignment.

Platform view/like/comment metrics are only shown when the connected platform API supplies them. Avero does not estimate missing metrics.

## Official platform connections

A creator must first be approved, then use `/creator connect` and complete the platform's official authorization. Avero polls connected accounts every 15 minutes and only auto-publishes uploads created after the account was connected. Manual `/creator submit` remains available as a fallback.

### Required environment variables

Set these as deployment secrets on both the bot and HTTP server services. Never commit real values.

- `CREATOR_TOKEN_ENCRYPTION_KEY`: a base64-encoded 32-byte key. Generate one with `openssl rand -base64 32`.
- `CREATOR_OAUTH_REDIRECT_URI`: the exact public callback URL, ending in `/creator/oauth/callback`.
- `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET`: Google OAuth web-client credentials. Enable YouTube Data API v3 and register the exact redirect URI.
- `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET`: TikTok developer-app credentials. The app must have Login Kit and Display API access approved, with `user.info.basic` and `video.list` scopes enabled.

Register the same callback URI with both platform apps. Run the Avero HTTP server (`npm run start`) alongside the bot (`npm run bot`), with the same database and the secrets above. The callback endpoint stores tokens encrypted at rest using AES-256-GCM. Refresh tokens are rotated and re-encrypted when the platform issues replacements. `/creator disconnect` revokes the platform token where supported and deletes the stored connection.

### Platform limitations

- YouTube monitoring uses the creator-authorized uploads playlist and YouTube Data API v3. API quota and Google OAuth consent/app verification requirements still apply.
- TikTok monitoring uses the official Display API. TikTok must approve the developer app and requested scopes; creators authorize their own accounts. If access is not approved or is revoked, automatic monitoring is unavailable and manual submissions remain the fallback.
- No platform scraping, unofficial endpoints, or password collection is used.

## Database and verification

Deploy the new PostgreSQL migration with the normal migration process. Validate both Prisma schemas and the SQLite compatibility workflow before switching a production database. Do not run a production migration until a backup and rollback plan are confirmed.

CI should cover PostgreSQL schema validation, isolated SQLite schema validation, repository tests, and command registration. A successful CI run does not replace a live test in a Discord server with the required intents, permissions, callback URL and platform credentials.
