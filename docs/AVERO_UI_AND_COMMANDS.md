# Avero Discord UI and command compatibility

## Command entry points

All commands exported by `src/bot/commands/index.js` are registered globally by
`src/register-commands.js`. The command registry test verifies unique, valid names
and executable handlers. New user-facing features should be slash-first.

The AI entry point is `/ai ask question:<text>`. It acknowledges the interaction
immediately, replies ephemerally, and calls the same AI service used by the optional
`avero <question>` message entry point. The AI service accepts a prompt and Discord
user ID directly, so it does not depend on a Message object.

## Message Content Intent

Avero currently requests `GuildMessages` and the privileged `MessageContent`
intent. Slash commands do not require Message Content. Avero cannot safely remove
that intent yet because these existing message-driven features still inspect text:

- `avero <question>` and the legacy `avero <command>` compatibility router.
- `+rep @member` and `-rep @member reason` reputation shortcuts.
- Configured autoresponder rules, which match message text.

Message milestones and reaction-perk handling are event/mention driven and should be
reviewed separately before changing gateway intents. Keep Message Content enabled
until the text-based features have been migrated, disabled, or intentionally retired.
Do not assume a date-based shutdown without an official Discord policy notice.

## Components V2 design rules

- Use Components V2 for new rich message layouts: Containers, Text Displays,
  Sections, Thumbnails, Media Galleries, Files, and Separators where useful.
- Use the existing select menu types for message controls: String, User, Role,
  Channel, and Mentionable selects. There is no separate API component named
  "Select V2".
- For modals, prefer Label components with supported inputs and selection
  components where the installed discord.js version exposes them.
- Use one compact Text Display for short content; add separators only when they
  improve scanning. Avoid tall, repetitive stacks.
- Respect Discord's 4,000-character Text Display, 10-child Container, and 40-component message limits.
- A Components V2 message must set `MessageFlags.IsComponentsV2`; do not combine
  it with legacy `content` or `embeds`.
- Use the shared `THEME`, semantic icon registry, and server emoji resolver.
  Keep accent colours meaningful and consistent.
- Use Discord Markdown intentionally: headings, emphasis, lists, blockquotes,
  inline/fenced code, links, timestamps, spoilers, and mentions. Escape
  untrusted user-provided text when inserting it into authored Markdown.
- Every interactive action needs an owner/permission check where applicable,
  prompt acknowledgement, expiry/error handling, and a useful empty state.
- Keep separators opt-in and validate that each Container stays within its 10-child limit.
- Test the serialized payloads and handler behavior; do not rely on screenshots
  alone for correctness.

## Release checklist

1. Run `npm run verify` and the CI matrix.
2. Register global commands with `npm run register:commands` only after review.
3. Confirm `GEMINI_API_KEY` is configured before advertising `/ai ask`.
4. Check the Message Content intent setting in the Developer Portal while the
   message-driven features remain active.
5. Deploy only after the PR is reviewed and merged. No production database
   migration is part of this UI/AI change.
