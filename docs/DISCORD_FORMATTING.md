# Discord formatting in Avero

AveroUI owns the reusable Discord text-formatting helpers. This guide records what Discord renders, how Avero should use it, and which popular “tricks” are not reliable.

## Text styles

| Purpose | Syntax | Use in Avero |
| --- | --- | --- |
| Bold | `**text**` | Important values, labels and outcomes |
| Italic | `*text*` or `_text_` | Light emphasis or short asides |
| Bold italic | `***text***` | Rare emphasis only |
| Underline | `__text__` | Short labels when bold is already used nearby |
| Underline + bold/italic | `__**text**__`, `__*text*__`, `__***text***__` | Avoid stacking styles unless it improves scanning |
| Strikethrough | `~~text~~` | Obsolete values or crossed-out previews |
| Spoiler | `||text||` | Puzzle answers and intentionally hidden reveals |
| Inline code | `\`value\`` | IDs, commands, settings, short technical values |
| Code block | triple backticks, optional language | Multi-line snippets and aligned technical output |

Discord supports three heading levels: `#`, `##`, and `###`. Put a space after the hashes and begin the heading at the start of a line. Avero panels use `##` for their title and `###` for section headings.

Subtext uses `-# text` at the start of a line. It is suitable for panel breadcrumbs, timestamps, status notes and compact metadata—not primary content.

## Lists and quotes

- Bullets: `- item` or `* item`.
- Numbered: `1. item`.
- Nested bullets: indent by two spaces.
- Single-line quote: `> quoted text`.
- Multi-line quote: `>>> quoted text` (everything after it in that message is part of the quote).

Keep lists short. Use Components V2 sections and separators for larger interactive layouts rather than simulating a full document in one text block.

## Links and previews

- Masked hyperlink: `[Avero documentation](https://example.com)`.
- Plain clickable URL without an embed preview: `<https://example.com>`.
- A bare URL may generate a link preview. Do not rely on previews for essential information.
- AveroUI only allows absolute HTTPS URLs without embedded username/password credentials.
- A masked link label should describe the destination. Do not hide a suspicious or unrelated destination behind friendly text.

## Mentions, commands, emoji and server navigation

| Target | Syntax |
| --- | --- |
| User | `<@USER_ID>` |
| Role | `<@&ROLE_ID>` |
| Channel | `<#CHANNEL_ID>` |
| Custom static emoji | `<:name:EMOJI_ID>` |
| Custom animated emoji | `<a:name:EMOJI_ID>` |
| Slash command | `</command:COMMAND_ID>` |
| Command with subcommand | `</command subcommand:COMMAND_ID>` |
| Server Channel & Roles | `<id:customize>` |
| Browse Channels | `<id:browse>` |
| Server Guide | `<id:guide>` |
| Linked Roles | `<id:linked-roles>` |
| Specific linked role | `<id:linked-roles:ROLE_ID>` |

Mention syntax can notify people. Avero must always set `allowedMentions` intentionally: default to `{ parse: [] }` for display-only tags, and explicitly allow only the intended user or role IDs for an action that truly needs a notification. Never use `@everyone` or `@here` as decorative text.

## Timestamps

Discord timestamp values are Unix time **in seconds**, not milliseconds. Discord localizes the display to each reader's locale and timezone.

| Style | Syntax | Display |
| --- | --- | --- |
| Short time | `<t:UNIX:t>` | 16:20 |
| Medium time | `<t:UNIX:T>` | 16:20:30 |
| Short date | `<t:UNIX:d>` | 20/04/2021 |
| Long date | `<t:UNIX:D>` | April 20, 2021 |
| Long date + short time | `<t:UNIX:f>` | April 20, 2021 at 16:20 |
| Full date + short time | `<t:UNIX:F>` | Tuesday, April 20, 2021 at 16:20 |
| Short date + short time | `<t:UNIX:s>` | 20/04/2021, 16:20 |
| Short date + medium time | `<t:UNIX:S>` | 20/04/2021, 16:20:30 |
| Relative | `<t:UNIX:R>` | 4 years ago / in 2 hours |

Use `R` for countdowns and age (“resets in…”), and pair it with `F` when the exact moment matters. Use `t` or `T` for compact schedules. AveroUI's `discordTimestamp(value, style)` accepts a Date or integer Unix seconds and validates all nine styles.

## Components V2 and embeds

Components V2 is not a Markdown trick; it is Discord's structured message layout system. Avero uses it for command panels, game menus, profiles and leaderboards.

- Text Display supports Discord Markdown, mentions and emoji.
- Container groups content and can have an accent color.
- Section can pair text with a button or thumbnail.
- Separator adds controlled spacing.
- Media Gallery and File expose attachments in Components V2.
- Buttons, String Select, User Select, Role Select, Mentionable Select and Channel Select provide interaction.
- Components V2 requires the `IS_COMPONENTS_V2` flag. Its messages use components instead of the legacy `content` and `embeds` fields.
- Text Display content has a 4,000-character limit; Components V2 messages allow up to 40 total components.

Legacy embeds remain useful for compact previews and media cards. Discord allows up to 10 rich embeds per message, 25 fields per embed, and 6,000 combined embed text characters. Prefer AveroUI's validated `createEmbed` helper.

## Popular “tricks” that are not dependable

- Discord message Markdown does not provide real tables, HTML, Markdown image syntax, checkboxes, or heading levels below `###`.
- Unicode “fancy fonts” are different characters, not a Discord font setting. They can harm readability and search/copy behavior.
- ANSI colored code blocks are a client-sensitive code-block effect, not a normal text color API. Avero should not use them for status or branding; use Components V2 accent colors or embed colors.
- Repeated punctuation, zero-width characters and invisible spacing are not a professional layout system.
- Markdown is not interpreted identically in every Discord surface. Keep formatting simple in modal labels, button labels and plain metadata; use Text Display for rich message content.
- Spoiler tags are not a security or privacy boundary. Never put secrets in a spoiler.

## AveroUI API

Import the shared helpers from `averoui/index.js`:

- `discordMarkdown`: bold, italic, boldItalic, underline, strikethrough, spoiler, inlineCode, codeBlock, heading, subtext, bulletList, numberedList, quote, multilineQuote, maskedLink and noPreviewLink.
- `discordTimestamp`: all nine timestamp styles.
- `slashCommandMention`: validates command paths and command snowflakes.
- `guildNavigationLink`: validates supported server-navigation links.
- Existing `userMention`, `roleMention`, `channelMention`, `safeHttpsUrl`, `formatHyperlink`, `createEmbed` and `createPanel` remain available.

Use `escapeMarkdown` for untrusted plain text before inserting it into a Markdown template. Do not escape complete trusted Markdown templates, because that would disable their formatting.

## Usage rules for Avero

1. One clear title, then one short description.
2. Use headings to divide meaningful sections; do not make every line a heading.
3. Bold the key value, not every sentence.
4. Use inline code for commands, IDs and literal settings.
5. Use relative timestamps for time remaining and absolute timestamps for exact schedules.
6. Use masked links only when the label is more useful than the URL; suppress previews for long raw URLs.
7. Make mentions non-pinging unless a command explicitly intends to notify a specific person.
8. Keep long technical output in code blocks and truncate before Discord limits.
9. Use Components V2 for interactive panels; do not imitate buttons with Markdown.
10. Prefer clear text over decorative emoji or stacked formatting.
