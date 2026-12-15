import test from "node:test";
import assert from "node:assert/strict";
import {
  THEME,
  ICONS,
  discordTimestamp,
  discordMarkdown,
  slashCommandMention,
  guildNavigationLink,
  escapeMarkdown,
  truncateText,
  userMention,
  roleMention,
  channelMention,
  safeHttpsUrl,
  formatHyperlink,
  createEmbed,
  createPanel,
  getFlaticonEmoji
} from "../averoui/index.js";

test("AveroUI exports a shared theme and Unicode-only semantic icons", () => {
  assert.equal(typeof THEME.colors.primary, "number");
  assert.equal(ICONS.success, "✓");
  assert.equal(ICONS.brand, "◈");
  assert.equal(typeof getFlaticonEmoji, "function");
  assert.equal(Object.values(ICONS).some((icon) => /[\u{1F300}-\u{1FAFF}]/u.test(icon)), false);
});

test("Components V2 panels default to one compact text display", () => {
  const panel = createPanel({
    title: "◈ Ready",
    description: "✓ **Online** · Latency `42 ms`",
    sections: ["**Gateway** `CONNECTED`"],
    accentColor: THEME.colors.success
  });
  const payload = panel.toJSON();

  assert.equal(payload.type, 17);
  assert.equal(payload.accent_color, THEME.colors.success);
  assert.equal(payload.components.length, 1);
  assert.equal(payload.components[0].type, 10);
  assert.match(payload.components[0].content, /Ready/);
  assert.match(payload.components[0].content, /Gateway/);
  assert.throws(() => createPanel({ accentColor: -1, title: "Invalid" }), /accentColor/);
  assert.throws(() => createPanel({ sections: Array.from({ length: 7 }, () => "section") }), /at most 6/);
  assert.throws(() => createPanel(), /at least one text block/);
  assert.throws(() => createPanel({ title: "x".repeat(2500), description: "y".repeat(1600) }), /Combined panel text/);
});

test("Components V2 separators are opt-in for layouts that need them", () => {
  const panel = createPanel({ title: "Details", sections: ["One", "Two"], separators: true });
  assert.ok(panel.toJSON().components.some((component) => component.type === 14));
  assert.throws(
    () => createPanel({ sections: ["One", "Two", "Three", "Four", "Five", "Six"], separators: true }),
    /no more than 10 container components/
  );
});

test("Discord timestamps support valid styles and reject invalid values", () => {
  assert.equal(discordTimestamp(0, "R"), "<t:0:R>");
  assert.equal(discordTimestamp(new Date(0), "d"), "<t:0:d>");
  assert.throws(() => discordTimestamp(1, "bad"), /Unsupported/);
  assert.throws(() => discordTimestamp("123"), /valid Date or integer/);
});

test("Markdown escaping and truncation validate inputs", () => {
  assert.equal(escapeMarkdown("*hello*"), "\\*hello\\*");
  assert.equal(truncateText("abcdefgh", 5), "abcd…");
  assert.equal(truncateText("abc", 5), "abc");
  assert.throws(() => escapeMarkdown(12), /string/);
  assert.throws(() => truncateText("abc", -1), /maxLength/);
});

test("mention helpers validate Discord snowflake IDs", () => {
  const id = "123456789012345678";
  assert.equal(userMention(id), "<@" + id + ">");
  assert.equal(roleMention(id), "<@&" + id + ">");
  assert.equal(channelMention(id), "<#" + id + ">");
  assert.throws(() => userMention("not-an-id"), /snowflake/);
});

test("link helpers allow HTTPS and reject unsafe protocols or credentials", () => {
  assert.equal(safeHttpsUrl("https://example.com"), "https://example.com/");
  assert.equal(formatHyperlink("https://example.com"), "<https://example.com/>");
  assert.throws(() => safeHttpsUrl("javascript:alert(1)"), /HTTPS/);
  assert.throws(() => safeHttpsUrl("https://user:pass@example.com"), /credentials/);
});

test("embed builder creates a Discord-compatible payload", () => {
  const embed = createEmbed({
    title: "Avero",
    description: "Welcome",
    footer: "Avero",
    timestamp: new Date("2026-01-01T00:00:00.000Z"),
    fields: [{ name: "Level", value: "5", inline: true }]
  });

  assert.equal(embed.color, THEME.colors.primary);
  assert.equal(embed.title, "Avero");
  assert.equal(embed.timestamp, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(embed.fields, [{ name: "Level", value: "5", inline: true }]);
});

test("embed builder rejects Discord limit violations and invalid URLs", () => {
  assert.throws(() => createEmbed({ title: "x".repeat(257) }), /title/);
  assert.throws(() => createEmbed({ fields: Array.from({ length: 26 }, () => ({ name: "x", value: "y" })) }), /at most 25/);
  assert.throws(() => createEmbed({ url: "http://example.com" }), /HTTPS/);
  assert.throws(() => createEmbed({ color: -1 }), /color/);
  assert.throws(() => createEmbed({ fields: [{ name: "x", value: "" }] }), /field 1 value/);
});

test("Discord Markdown helpers cover supported styles and structured text", () => {
  assert.equal(discordMarkdown.bold("ready"), "**ready**");
  assert.equal(discordMarkdown.italic("ready"), "*ready*");
  assert.equal(discordMarkdown.boldItalic("ready"), "***ready***");
  assert.equal(discordMarkdown.underline("ready"), "__ready__");
  assert.equal(discordMarkdown.strikethrough("ready"), "~~ready~~");
  assert.equal(discordMarkdown.spoiler("answer"), "||answer||");
  assert.equal(discordMarkdown.inlineCode("a`b"), "``a`b``");
  assert.equal(discordMarkdown.heading("Title", 3), "### Title");
  assert.equal(discordMarkdown.subtext("meta"), "-# meta");
  assert.equal(discordMarkdown.bulletList(["one", "two"]), "- one\\n- two");
  assert.equal(discordMarkdown.numberedList(["one", "two"]), "1. one\\n2. two");
  assert.equal(discordMarkdown.quote("quoted"), "> quoted");
  assert.equal(discordMarkdown.multilineQuote("quoted\\nline"), ">>> quoted\\nline");
  assert.equal(discordMarkdown.maskedLink("Avero docs", "https://example.com"), "[Avero docs](https://example.com/)");
  assert.equal(discordMarkdown.noPreviewLink("https://example.com"), "<https://example.com/>");
  assert.throws(() => discordMarkdown.heading("bad", 4), /levels/);
  assert.throws(() => discordMarkdown.codeBlock("x", "bad language"), /language/);
});

test("Discord command and guild navigation helpers validate identifiers", () => {
  const id = "123456789012345678";
  assert.equal(slashCommandMention("profile edit", id), "</profile edit:" + id + ">");
  assert.equal(guildNavigationLink("guide"), "<id:guide>");
  assert.equal(guildNavigationLink("linked-roles", id), "<id:linked-roles:" + id + ">");
  assert.throws(() => slashCommandMention("profile", "bad"), /snowflake/);
  assert.throws(() => guildNavigationLink("unknown"), /Unsupported/);
});

test("Discord timestamps include all nine official styles", () => {
  for (const style of ["t", "T", "d", "D", "f", "F", "s", "S", "R"]) {
    assert.equal(discordTimestamp(0, style), "<t:0:" + style + ">");
  }
});
