import { escapeMarkdown } from "./text.js";
import { safeHttpsUrl } from "./links.js";

function text(value, label = "Text") {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(label + " must be a non-empty string.");
  }
  return value;
}

function wrap(value, prefix, suffix = prefix) {
  return prefix + text(value) + suffix;
}

export const bold = (value) => wrap(value, "**");
export const italic = (value) => wrap(value, "*");
export const underline = (value) => wrap(value, "__");
export const strikethrough = (value) => wrap(value, "~~");
export const boldItalic = (value) => wrap(value, "***");
export const underlineBold = (value) => wrap(value, "__**", "**__");
export const underlineItalic = (value) => wrap(value, "__*", "*__");
export const underlineBoldItalic = (value) => wrap(value, "__***", "***__");
export const spoiler = (value) => wrap(value, "||");

export function inlineCode(value) {
  return "`" + text(value, "Code").replaceAll("`", "ˋ") + "`";
}

export function codeBlock(value, language = "") {
  const safeLanguage = language === "" ? "" : String(language);
  if (safeLanguage && !/^[a-z0-9_+-]{1,20}$/i.test(safeLanguage)) {
    throw new TypeError("Code block language must be a short language identifier.");
  }
  return "```" + safeLanguage + "\n" + text(value, "Code").replaceAll("```", "ˋˋˋ") + "\n```";
}

export function heading(value, level = 2) {
  if (!Number.isInteger(level) || level < 1 || level > 3) {
    throw new RangeError("Discord headings support levels 1 through 3.");
  }
  return "#".repeat(level) + " " + text(value, "Heading");
}

export function subtext(value) {
  return "-# " + text(value, "Subtext");
}

export function quote(value) {
  return "> " + text(value, "Quote").replaceAll("\n", "\n> ");
}

export function blockQuote(value) {
  return ">>> " + text(value, "Quote");
}

function formatList(values, marker) {
  if (!Array.isArray(values) || values.length === 0 || values.some((value) => typeof value !== "string" || !value.trim())) {
    throw new TypeError("A Discord list requires a non-empty array of text items.");
  }
  return values.map((value, index) => marker(index) + " " + value).join("\n");
}

export const bulletList = (values) => formatList(values, () => "-");
export const numberedList = (values) => formatList(values, (index) => (index + 1) + ".");

export function maskedLink(label, url) {
  return "[" + escapeMarkdown(text(label, "Link label")) + "](" + safeHttpsUrl(url) + ")";
}

export function rawLink(url) {
  return "<" + safeHttpsUrl(url) + ">";
}
