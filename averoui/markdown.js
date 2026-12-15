import { escapeMarkdown } from "./text.js";
import { safeHttpsUrl } from "./links.js";

function requireText(value, label) {
  if (typeof value !== "string" || value.length === 0) throw new TypeError(label + " must be a non-empty string.");
  return value;
}

function wrap(value, left, right = left) {
  return left + requireText(value, "Formatted text") + right;
}

export const discordMarkdown = Object.freeze({
  bold: (value) => wrap(value, "**"),
  italic: (value) => wrap(value, "*"),
  boldItalic: (value) => wrap(value, "***"),
  underline: (value) => wrap(value, "__"),
  strikethrough: (value) => wrap(value, "~~"),
  spoiler: (value) => wrap(value, "||"),
  inlineCode(value) {
    requireText(value, "Code");
    const runs = value.match(/`+/g) ?? [];
    const fence = "`".repeat(Math.max(1, ...runs.map((run) => run.length + 1)));
    return fence + value + fence;
  },
  codeBlock(value, language = "") {
    requireText(value, "Code");
    if (typeof language !== "string" || !/^[a-z0-9_+-]{0,20}$/i.test(language)) {
      throw new TypeError("Code block language must be a short language identifier.");
    }
    const runs = value.match(/`{3,}/g) ?? [];
    const fence = "`".repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
    return fence + language + "\n" + value + "\n" + fence;
  },
  heading(value, level = 2) {
    if (!Number.isInteger(level) || level < 1 || level > 3) throw new RangeError("Discord headings support levels 1–3.");
    return "#".repeat(level) + " " + requireText(value, "Heading");
  },
  subtext: (value) => "-# " + requireText(value, "Subtext"),
  bulletList(items) {
    if (!Array.isArray(items) || items.length === 0 || items.some((item) => typeof item !== "string" || !item.trim())) {
      throw new TypeError("A bullet list requires non-empty text items.");
    }
    return items.map((item) => "- " + item).join("\n");
  },
  numberedList(items) {
    if (!Array.isArray(items) || items.length === 0 || items.some((item) => typeof item !== "string" || !item.trim())) {
      throw new TypeError("A numbered list requires non-empty text items.");
    }
    return items.map((item, index) => (index + 1) + ". " + item).join("\n");
  },
  quote: (value) => "> " + requireText(value, "Quote"),
  multilineQuote: (value) => ">>> " + requireText(value, "Quote"),
  maskedLink(label, url) {
    requireText(label, "Link label");
    return "[" + escapeMarkdown(label) + "](" + safeHttpsUrl(url) + ")";
  },
  noPreviewLink: (url) => "<" + safeHttpsUrl(url) + ">"
});

export function slashCommandMention(name, commandId) {
  if (typeof name !== "string" || !/^[a-z0-9_-]+(?: [a-z0-9_-]+){0,2}$/i.test(name)) {
    throw new TypeError("Command name must be a valid Discord command path.");
  }
  if (typeof commandId !== "string" || !/^\d{17,20}$/.test(commandId)) {
    throw new TypeError("Command ID must be a Discord snowflake string.");
  }
  return "</" + name + ":" + commandId + ">";
}

const GUILD_NAVIGATION_TYPES = new Set(["customize", "browse", "guide", "linked-roles"]);

export function guildNavigationLink(type, id) {
  if (type === "linked-roles" && id !== undefined) {
    if (typeof id !== "string" || !/^\d{17,20}$/.test(id)) throw new TypeError("Linked role ID must be a Discord snowflake string.");
    return "<id:linked-roles:" + id + ">";
  }
  if (!GUILD_NAVIGATION_TYPES.has(type)) throw new TypeError("Unsupported Discord guild navigation type.");
  if (id !== undefined) throw new TypeError("Only linked-roles navigation accepts a role ID.");
  return "<id:" + type + ">";
}
