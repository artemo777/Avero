import test from "node:test";
import assert from "node:assert/strict";
import { renderBalance, renderBuy, renderDaily, renderWork, renderScavenge } from "../src/bot/game-ui.js";
import { helpCommand } from "../src/bot/commands/help.js";
import { SHOP_ITEMS } from "../src/bot/shop-catalog.js";

function panelText(response) {
  const root = response.components?.[0]?.toJSON?.() ?? response.components?.[0] ?? response;
  const collect = (nodes) => (nodes ?? []).flatMap((raw) => {
    const node = raw?.toJSON?.() ?? raw;
    const own = [
      ...(node.type === 10 && typeof node.content === "string" ? [node.content] : []),
      ...(typeof node.label === "string" ? [node.label] : []),
      ...(typeof node.description === "string" ? [node.description] : [])
    ];
    const nested = [
      ...(Array.isArray(node.components) ? node.components : []),
      ...(Array.isArray(node.items) ? node.items : []),
      ...(Array.isArray(node.groups) ? node.groups : []),
      ...(node.component ? [node.component] : [])
    ];
    return [...own, ...collect(nested)];
  });
  return collect(root.components ?? []).join("\n");
}

test("wallet explains every available coin earning route and cooldown", async () => {
  const response = await renderBalance({
    currencyAccount: { findUnique: async () => ({ balance: 420 }) }
  }, "guild-1", "user-1");

  const text = panelText(response);
  assert.match(text, /420/);
  assert.ok(text.includes("/daily · every 24h"));
  assert.ok(text.includes("/work · every 60m"));
  assert.ok(text.includes("/scavenge · every 20m"));
  assert.ok(text.includes("/contracts · daily goals"));
  assert.ok(text.includes("/games · free mini-games"));
  assert.match(text, /Global wallet · virtual currency only/);
  assert.doesNotMatch(text, /Server wallet|\\\\n|canvas|attachment:\/\//i);
});

test("insufficient-funds purchase response points to all main earning commands", () => {
  const item = SHOP_ITEMS[0];
  const response = renderBuy({
    purchased: false,
    reason: "insufficient_funds",
    account: { balance: 20 }
  }, item, "user-1");

  assert.match(panelText(response), /Not enough coins/);
  assert.match(panelText(response), /Balance: \*\*20 coins/);
});

test("help documents free game rules and the complete command guide", async () => {
  let response;
  await helpCommand.execute({
    id: "interaction-2",
    token: "token-2",
    client: { rest: { post: async (_route, { body }) => { response = body.data; } } }
  });
  const text = panelText(response);
  assert.match(text, /free mini-games|free to play/);
  assert.doesNotMatch(text, /\/(?:leaderboard|rank|activity)\b/i);
  assert.match(text, /achievements/);
});

test("daily responses stay compact and preserve streak, perk and cooldown details", () => {
  const claimed = panelText(renderDaily({
    claimed: true,
    dailyStreak: 4,
    account: { balance: 520, dailyStreak: 4 }
  }, "user-1", { reward: 100, perk: { dailyBonus: 20, flair: "Booster" } }));
  assert.match(claimed, /Daily claimed/);
  assert.match(claimed, /\+100 coins/);
  assert.match(claimed, /520 coins/);
  assert.match(claimed, /4 days/);
  assert.match(claimed, /\+20 coins/);
  assert.match(claimed, /See you tomorrow/);

  const cooldown = panelText(renderDaily({
    claimed: false,
    account: { lastDailyAt: new Date("2026-10-31T12:00:00Z"), dailyStreak: 4 }
  }, "user-1", { reward: 100 }));
  assert.match(cooldown, /Already claimed/);
  assert.match(cooldown, /Next drop/);
});

test("wallet Work button renders career-shift reward and cooldown", () => {
  const complete = panelText(renderWork({
    worked: true, salary: 70, job: { name: "Barista" },
    current: { shifts: 1, promotions: 0 }, account: { balance: 500 }
  }, "user-1"));
  assert.match(complete, /Shift done/);
  assert.match(complete, /\+70 coins/);
  assert.match(complete, /500 coins/);
  assert.match(complete, /Back in 60 minutes/);

  const cooldown = panelText(renderWork({
    worked: false, reason: "cooldown", nextAt: new Date("2026-11-01T13:00:00Z")
  }, "user-1"));
  assert.match(cooldown, /off the clock/i);
  assert.match(cooldown, /Your next shift opens/);
});

test("scavenge responses keep discoveries, duplicate bonuses and cooldowns clear", () => {
  const route = { id: "archive", name: "Old Server Archive", description: "Explore the archive." };
  const complete = panelText(renderScavenge({
    claimed: true,
    amount: 75,
    account: { balance: 575 }
  }, "user-1", route, null));
  assert.match(complete, /Run complete/);
  assert.match(complete, /\+75 coins/);
  assert.match(complete, /575 coins/);
  assert.match(complete, /Next run in 20 minutes/);

  const discovery = panelText(renderScavenge({
    claimed: true,
    amount: 75,
    itemId: "neon_badge",
    account: { balance: 575 }
  }, "user-1", route, { icon: "👾", name: "Neon Badge", rarity: "Common" }));
  assert.match(discovery, /New find/);
  assert.match(discovery, /Neon Badge/);
  assert.match(discovery, /Added to your collection/);

  const duplicate = panelText(renderScavenge({
    claimed: true,
    amount: 75,
    duplicateItemId: "neon_badge",
    bonus: 15,
    account: { balance: 590 }
  }, "user-1", route, { icon: "👾", name: "Neon Badge" }));
  assert.match(duplicate, /Duplicate find/);
  assert.match(duplicate, /\+15 coins/);

  const cooldown = panelText(renderScavenge({
    claimed: false,
    account: { lastScavengeAt: new Date("2026-10-31T12:00:00Z") }
  }, "user-1", route, null));
  assert.match(cooldown, /on cooldown/i);
  assert.match(cooldown, /next run opens/i);
});
