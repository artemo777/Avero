import test from "node:test";
import assert from "node:assert/strict";
import { buildConfigPanel, buildDiagnosticsPanel } from "../src/bot/commands/config.js";

test("diagnostics panel reports autoresponder health without progression systems", async () => {
  const prisma = { autoResponseRule: { count: async () => 4 } };
  const payload = await buildDiagnosticsPanel(prisma, "guild-1", "Test Server");
  const content = payload.components[0].toJSON().components.filter((part) => part.type === 10).map((part) => part.content).join("\n");
  assert.match(content, /Enabled autoresponder rules · 4/);
  assert.doesNotMatch(content, /ENGAUGE XP DELIVERY|ACTIVITY REWARDS|LEADERBOARDS/i);
});


test("config dashboard summarizes role bonuses and separates understandable settings sections", () => {
  const panel = buildConfigPanel({
    gamesEnabled: true, currencyEnabled: true, dailyReward: 100,
    workMinReward: 60, workMaxReward: 120, roleBonusRules: [{ roleId: "12345678901234567", coins: 25, gems: 2 }],
    profileName: "Avero", profileBio: "A friendly bot", profileTheme: "violet"
  }, "Test Server");
  const content = panel.components[0].toJSON().components
    .filter((part) => part.type === 10 || part.type === 9)
    .map((part) => part.type === 10 ? part.content : part.components.map((entry) => entry.content ?? "").join("\\n"))
    .join("\\n");
  assert.match(content, /SYSTEM STATUS/);
  assert.match(content, /DAILY ECONOMY/);
  assert.match(content, /1 custom reward and vote rule configured/);
  const componentIds = panel.components[0].toJSON().components.flatMap((part) =>
    part.type === 1 ? part.components.map((entry) => entry.custom_id) :
      part.type === 9 && part.accessory?.custom_id ? [part.accessory.custom_id] : []
  );
  assert.equal(new Set(componentIds).size, componentIds.length);
});
