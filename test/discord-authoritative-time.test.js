import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("dispatcher passes Discord event time and safely falls back when absent", () => {
 assert.match(read("src/bot.js"), /now: new Date\(interaction\.createdTimestamp\s*\?\?\s*Date\.now\(\)\)/);
 assert.match(read("src/bot/commands/work.js"), /bonusCoins:[\s\S]*?now/);
});
test("ping reports meaningful host clock drift", () => {
 assert.match(read("src/bot/commands/ping.js"), /Server clock differs from Discord/);
});
test("pet cooldown notices use live Discord relative timestamps", () => {
 assert.match(read("src/bot/commands/pet.js"), /<t:" \+ Math\.floor\(result\.nextAt\.getTime\(\) \/ 1000\) \+ ":R>/);
 assert.match(read("src/bot/pet-ui.js"), /discordTimestamp\(result\.nextAt, "R"\)/);
});
