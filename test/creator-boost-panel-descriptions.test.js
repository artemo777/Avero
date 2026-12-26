import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Creator Boost staff panels provide required descriptions", () => {
  const source = readFileSync(new URL("../src/bot/commands/config.js", import.meta.url), "utf8");
  assert.match(source, /title: "Creator Boost · staff overview"[\s\S]*?description: "Review creator applications, server activity, connected accounts, and active reward milestones\."/);
  assert.match(source, /title: "Creator Boost · milestones"[\s\S]*?description: "Review active reward milestones, add or edit thresholds, and configure milestone roles for this server\."/);
});
