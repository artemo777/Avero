# AveroUI Discord formatting guide

AveroUI treats Discord formatting as a small design system. Use formatting to communicate hierarchy, state, time, navigation, and emphasis—not as decoration on every line.

## Supported Discord text syntax

| Purpose | Syntax | Guidance |
| --- | --- | --- |
| Bold | `**text**` | Important values, action names, short labels |
| Italic | `*text*` or `_text_` | Light emphasis or titles |
| Underline | `__text__` | Rare emphasis; avoid using it for ordinary labels |
| Bold + italic | `***text***` | Strong emphasis, used sparingly |
| Underline + emphasis | `__**text**__`, `__*text*__`, `__***text***__` | Supported combinations; generally avoid in compact bot UI |
| Strikethrough | `~~text~~` | Old value, cancelled item, or completed/removed entry |
| Spoiler | `||text||` | Optional reveal of game answers or spoiler-sensitive content |
| Heading | `# Title`, `## Title`, `### Title` | Use at the beginning of a line; space after hashes is required |
| Subtext | `-# secondary text` | Metadata, timestamps, short hints, attribution |
| Bullet list | `- item` or `* item` | Short unordered choices |
| Numbered list | `1. item` | Ordered steps or rankings |
| Nested list | Two leading spaces then `- item` | Use only for a clear parent/child relationship |
| Inline code | `\x60value\x60` | Commands, IDs, settings, errors, exact values |
| Code block | Three backticks around multiple lines | Logs, code, configuration examples |
| Syntax-highlighted block | Three backticks + language name | Use a real language identifier such as `js`, `json`, `bash`, `sql` |
| Single-line quote | `> text` | User-provided text, a short note, or a callout |
| Multi-line quote | `>>> text` | One continuous quoted passage |
| Masked link | `[label](https://...)` | Human-friendly trusted destinations |
| Raw link | `<https://...>` | Compact link without a preview |

### Combining styles

Discord supports combinations such as `***bold italic***`, `__**underlined bold**__`, and `__*underlined italic*__`. Keep combinations rare; a clear heading and short bold labels are usually easier to scan.

### Code and spoilers

Inline code is best for short exact values. Fenced code blocks are best for multi-line content. A language tag can enable syntax coloring, but it does not validate or execute the code.

Spoiler markers do not hide text inside code blocks. A spoiler can also wrap a link, which hides the link text and its preview until revealed.

### Links and mentions

Masked links use `[label](https://example.com)`. AveroUI's link helpers accept HTTPS URLs only and reject embedded credentials and non-HTTPS protocols.

Discord mention forms:
- User: `<@USER_ID>`
- Role: `<@&ROLE_ID>`
- Channel: `<#CHANNEL_ID>`
- Slash command: `</command:COMMAND_ID>`
- Subcommand: `</command subcommand:COMMAND_ID>`
- Custom static emoji: `<:name:EMOJI_ID>`
- Custom animated emoji: `<a:name:EMOJI_ID>`

Mentions can notify people. For generated announcements, leaderboard rows, logs, or any display-only reference, set `allowedMentions: { parse: [] }` (discord.js camelCase) or the API equivalent `allowed_mentions: { parse: [] }`. This keeps mention-shaped names visible without pinging. Do not rely on formatting alone to suppress notifications.

### Timestamps

Discord timestamps use Unix time in **seconds**, not milliseconds:

| Style | Syntax | Display intent |
| --- | --- | --- |
| Short time | `<t:UNIX:t>` | 16:20 |
| Medium time | `<t:UNIX:T>` | 16:20:30 |
| Short date | `<t:UNIX:d>` | 20/04/2021 |
| Long date | `<t:UNIX:D>` | April 20, 2021 |
| Date + short time | `<t:UNIX:f>` | April 20, 2021 at 16:20 |
| Full date + short time | `<t:UNIX:F>` | Tuesday, April 20, 2021 at 16:20 |
| Relative | `<t:UNIX:R>` | in 2 hours / 3 days ago |

The viewer's Discord locale and timezone determine the rendered date/time. Prefer `R` for cooldowns and upcoming resets; use `f` for a precise event time; use `F` for a major event announcement. Include both relative and absolute time only when it adds clarity.

### Server navigation references

Discord supports special server-navigation references such as `<id:customize>`, `<id:browse>`, `<id:guide>`, and `<id:linked-roles>`. Avero should only emit these when the destination exists and the context makes the navigation useful. They are not substitutes for normal channel or role mentions.

## Rich message layout is not Markdown

Use the right Discord surface for the job:
- **Components V2**: structured interactive panels, containers, sections, thumbnails, separators, buttons, and select menus. Once enabled on a message, traditional `content` and `embeds` are unavailable for that message; put text in Text Display components and media in the appropriate component.
- **Embeds**: compact summaries, field grids, thumbnails, images, timestamps, and linkable titles. Respect Discord's embed limits.
- **Buttons and selects**: actions and choices, not decoration. Labels should describe the action.
- **Files and media**: attachments or media components, not Markdown image syntax.
- **Tables**: Discord message Markdown does not provide a dependable table layout. Use short lists, embed fields, or Components V2 sections instead.

## Unofficial / unreliable tricks

ANSI color escape sequences inside `ansi` code blocks are an unofficial rendering trick. Client support and appearance can vary, and they are not semantic text colors. AveroUI deliberately does not depend on them for status or meaning. Use theme accent colors, embed colors, and Components V2 container accents instead.

Fancy Unicode alphabets, invisible characters, excessive emoji, and decorative divider spam are not accessibility-friendly and can render inconsistently. Do not use them for core labels, commands, IDs, or status.

## AveroUI usage rules

1. One clear heading per panel; use subtext for metadata rather than another heading.
2. Bold only the key value or action. Do not bold whole paragraphs.
3. Use inline code for literal commands, identifiers, configuration keys, and technical values.
4. Use relative timestamps for cooldowns and reset countdowns; use absolute timestamps for scheduled events.
5. Use masked links only for trusted, validated HTTPS destinations.
6. Use mention helpers for real Discord entities; pair display-only mentions with disabled allowed mentions.
7. Use lists for steps and choices. Use Components V2 or embed fields when the content is structured.
8. Spoilers are opt-in reveal, not a way to conceal important instructions or errors.
9. Keep messages concise. Do not stack every supported style into one response.
10. Escape user-controlled text before placing it into Markdown when it should be displayed literally.

## Shared helper API

Import from `averoui/index.js`:
- `bold`, `italic`, `underline`, `strikethrough`, `boldItalic`, `underlineBold`, `underlineItalic`, `underlineBoldItalic`, `spoiler`
- `inlineCode`, `codeBlock`, `heading`, `subtext`, `quote`, `blockQuote`
- `bulletList`, `numberedList`, `maskedLink`, `rawLink`
- Existing helpers: `discordTimestamp`, `escapeMarkdown`, `userMention`, `roleMention`, `channelMention`, `formatHyperlink`, `createEmbed`, and `createPanel`

Example:

```js
import { heading, bold, inlineCode, discordTimestamp, maskedLink } from "../../averoui/index.js";

const content = [
  heading("Shift complete", 2),
  bold("+120 coins") + " added to your wallet.",
  "Next shift: " + discordTimestamp(nextAt, "R"),
  maskedLink("View career guide", "https://example.com/careers")
].join("\\n\\n");
```

## Collapsibles and overflow menus

AveroUI exposes validated payload helpers for Discord's newer Components V2 layouts. They return API component objects so they can be used alongside the existing raw Components V2 response helper without depending on preview-only discord.js builder classes.

- `createCollapsible({ items })` creates a type-24 collapsible. Each item needs a plain-text `label` and at least one supported child component. Collapsing is client-side and does not create an interaction.
- `createOverflowMenu({ groups, linkOnly })` creates a type-25 menu with up to 8 groups and 8 menu action items total. Action items use `customId` for app interactions or `style: "danger"` for destructive actions; link items use `style: "link"` and an HTTPS `url`.
- `createOverflowMenuRow({ menus })` wraps one to five overflow menus in the required Action Row placement.

Example:

```js
import {
  createCollapsible,
  createOverflowMenu,
  createOverflowMenuRow
} from "../../averoui/index.js";

const components = [
  createCollapsible({
    items: [{
      label: "More information",
      description: "Optional details",
      components: [{ type: 10, content: "Expanded text goes here." }]
    }]
  }),
  createOverflowMenuRow({
    menus: [createOverflowMenu({
      groups: [{
        label: "Navigation",
        items: [
          { label: "Open settings", customId: "settings_open" },
          { label: "Documentation", style: "link", url: "https://example.com/docs" }
        ]
      }]
    })]
  })
];
```

For a **component embed** context, pass `linkOnly: true` to `createOverflowMenu`. The helper rejects action items with `customId`; every menu item must use link style, just like buttons in component embeds. These link items navigate directly and do not send an interaction to Avero.

Overflow-menu action items in ordinary messages send component interactions with component type `26`. Avero's interaction router treats those as button-like interactions, so existing custom-ID handlers can be reused. Link-style items and collapsible expand/collapse actions do not invoke the bot.

These helpers produce API payloads; the caller must still send them in a Components V2 message with `MessageFlags.IsComponentsV2` (or the raw equivalent flag `1 << 15`). Overflow menus must be placed in an Action Row or a Section accessory. Do not nest collapsibles.

## Creator Boost response pattern

Creator Boost uses the shared AveroUI system for every rich response surface:

- `createPanel` for application cards, review outcomes, private status, dashboards, leaderboards and showcase posts.
- `THEME.colors` for consistent primary, success, warning, muted and danger states.
- `escapeMarkdown`, `maskedLink` and the mention helpers for safe user-supplied descriptions, validated platform links and display-only Discord references.
- `discordTimestamp` for relative application and review times.
- `getServerEmoji` and `getAssetSymbol` for available server emoji and the registered Avero coin symbol, with text fallbacks.
- Components V2 is used for structured panels; interaction follow-ups remain ordinary compatible responses where Discord's webhook endpoint requires it.

Keep Creator Boost panels to one clear title, one short explanation, a few high-value details and a concise footer. Do not add decorative separators to every section. Private application and dashboard details must remain ephemeral; public leaderboards and showcase announcements must suppress unintended mention notifications.

## Official references

- Discord Support — Markdown Text 101: https://support.discord.com/hc/en-us/articles/210298617-Markdown-Text-101-Chat-Formatting-Bold-Italic-Underline
- Discord Support — Spoiler Tags: https://support.discord.com/hc/en-us/articles/360022320632-Spoiler-Tags
- Discord Developer Docs — Message Formatting: https://discord.com/developers/docs/reference#message-formatting
- Discord Developer Docs — Components Reference: https://discord.com/developers/docs/components/reference
- Discord Developer Docs — Receiving and Responding to Interactions: https://discord.com/developers/docs/interactions/receiving-and-responding
