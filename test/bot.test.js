import test from "node:test";
import assert from "node:assert/strict";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { THEME } from "../averoui/index.js";
import { createCommandMap, getCommandDefinitions } from "../src/bot/command-registry.js";
import { loadBotConfig, requireApplicationId } from "../src/bot/config.js";
import { pingCommand } from "../src/bot/commands/ping.js";
import { setupCommand } from "../src/bot/commands/setup.js";
import { helpCommand } from "../src/bot/commands/help.js";
import { profileCommand, profileEditCommand, handleProfileBioModal } from "../src/bot/commands/profile.js";
import { commands } from "../src/bot/commands/index.js";
import { createGamePanel, handleGameComponent, readComponentId, renderCollectionSets, renderGames, renderInventory, runCoinflip, runRps } from "../src/bot/game-ui.js";
import { buildConfigPanel, buildCreatorBoostConfigPanel } from "../src/bot/commands/config.js";
import { acknowledgeComponentUpdate } from "../src/bot/interaction-ack.js";
import { creatorCommand } from "../src/bot/commands/creator.js";

test("bot configuration requires a token without exposing its value", () => {
  assert.throws(() => loadBotConfig({}), /DISCORD_TOKEN is required/);
  assert.deepEqual(loadBotConfig({
    DISCORD_TOKEN: " test-token ",
    DISCORD_CLIENT_ID: " app-id ",
    DISCORD_GUILD_ID: " guild-id "
  }), {
    token: "test-token",
    clientId: "app-id",
    guildId: "guild-id",
  });
});

test("legacy guild allowlist environment values do not restrict bot configuration", () => {
  const config = loadBotConfig({
    DISCORD_TOKEN: "token",
    AVERO_ALLOWED_GUILD_IDS: "not-a-server-id,anything"
  });
  assert.equal(config.token, "token");
  assert.equal("allowedGuildIds" in config, false);
});

test("command registration requires the application ID for global registration", () => {
  assert.throws(() => requireApplicationId({}), /DISCORD_CLIENT_ID is required/);
  assert.equal(requireApplicationId({ clientId: "app-id" }), "app-id");
});

test("command map validates and registers the ping command", () => {
  const map = createCommandMap([pingCommand]);
  assert.equal(map.get("ping"), pingCommand);
  assert.deepEqual(getCommandDefinitions([pingCommand]), [{
    name: "ping",
    description: "Check Avero's response and gateway latency."
  }]);
});

test("command map rejects duplicate command names", () => {
  assert.throws(() => createCommandMap([pingCommand, pingCommand]), /Duplicate command name: ping/);
});

test("game UI Components V2 panels honor the requested accent color", () => {
  const panel = createGamePanel({ title: "Accent test", description: "Test", color: THEME.colors.success }).toJSON();
  assert.equal(panel.accent_color, THEME.colors.success);
});

test("game UI panels reject Components V2 container child overflow", () => {
  assert.throws(() => createGamePanel({
    title: "Too many children",
    description: "Test",
    sections: Array.from({ length: 9 }, (_, index) => "Section " + index),
    sectionButtons: Array.from({ length: 9 }, (_, index) => ({ customId: "section-" + index, label: "Open" }))
  }), /no more than 10 direct child components/);
});

test("game UI panels reject overlong text displays", () => {
  assert.throws(() => createGamePanel({
    title: "Long text",
    description: "x".repeat(4001)
  }), /4,000 characters/);
});

test("game UI panels accept omitted optional section button slots", () => {
  const panel = createGamePanel({
    title: "Optional section buttons",
    description: "Test",
    sections: ["First", "Second"],
    sectionButtons: [undefined, null]
  });
  assert.equal(panel.toJSON().components.filter((component) => component.type === 9).length, 0);
});

test("game UI panels reject malformed select menu rows", () => {
  assert.throws(() => createGamePanel({
    title: "Invalid selector row",
    description: "Test",
    selectMenus: [{ type: 1, components: [{ type: 3 }, { type: 3 }] }]
  }), /own Action Row/);
});

test("game UI panels reject section button rows over Discord's five-button limit", () => {
  assert.throws(() => createGamePanel({
    title: "Too many section buttons",
    description: "Test",
    sections: ["Section"],
    sectionButtons: [[1, 2, 3, 4, 5, 6].map((index) => ({
      customId: "section-" + index,
      label: "Button " + index
    }))]
  }), /between 1 and 5 buttons/);
});

test("ping command uses a compact shared AveroUI Components V2 panel", async () => {
  let response;
  await pingCommand.execute({
    createdTimestamp: Date.now(),
    client: { ws: { ping: 38 } },
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
  });

  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  const panel = response.components[0].toJSON();
  assert.equal(panel.type, 17);
  assert.equal(panel.accent_color, THEME.colors.success);
  assert.equal(panel.components.length, 1);
  assert.match(panel.components[0].content, /Pong/);
  assert.match(panel.components[0].content, /Interaction/);
});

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

test("RPS is free to play and rewards wins without wagers", async () => {
  const { rpsCommand } = await import("../src/bot/commands/rps.js");
  let response;
  const account = { guildId: "12345678901234567", userId: "user-1", balance: 0, lastGameRewardAt: null };
  const transactions = [];
  const prisma = {
    $transaction: async (callback) => callback(prisma),
    currencyTransaction: {
      create: async ({ data }) => { transactions.push(data); return data; }
    },
    currencyAccount: {
      upsert: async () => account,
      updateMany: async ({ where, data }) => {
        if (where.OR && account.lastGameRewardAt !== null) return { count: 0 };
        account.balance += data.balance.increment;
        account.lastGameRewardAt = data.lastGameRewardAt;
        return { count: 1 };
      },
      findUnique: async () => ({ ...account })
    }
  };
  await rpsCommand.execute({
    guildId: "12345678901234567",
    user: { id: "user-1" },
    options: { getString: () => "rock" },
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
  }, { prisma });
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  const text = panelText(response);
  assert.match(text, /DUEL DECK/);
  assert.match(text, /You:/);
  assert.match(text, /Avero:/);
  assert.match(text, /No wagers/i);
  assert.equal(transactions.filter((entry) => entry.type === "rps_reward").length,
    transactions.some((entry) => entry.type === "rps_win") ? 1 : 0);
  assert.ok(response.components[0].toJSON().components.some((component) => component.type === 1));
});

test("RPS rejects direct messages and invalid choices", async () => {
  const { rpsCommand } = await import("../src/bot/commands/rps.js");
  const replies = [];
  const interaction = {
    guildId: null,
    options: { getString: () => "coinflip" },
    deferReply: async () => {},
    editReply: async (payload) => { replies.push(payload); },
    reply: async (payload) => { replies.push(payload); }
  };
  await rpsCommand.execute(interaction);
  assert.deepEqual(replies[0], {
    content: "Games can only be played inside a server.",
    flags: MessageFlags.Ephemeral
  });

  interaction.guildId = "12345678901234567";
  await rpsCommand.execute(interaction);
  assert.deepEqual(replies[1], {
    content: "Choose rock, paper, or scissors.",
    flags: MessageFlags.Ephemeral
  });
});

test("daily and guess commands reject direct messages privately", async () => {
  const { dailyCommand } = await import("../src/bot/commands/daily.js");
  const { guessCommand } = await import("../src/bot/commands/guess.js");
  const replies = [];
  const interaction = {
    guildId: null,
    user: { id: "user-1" },
    options: { getInteger: () => 3 },
    deferReply: async () => {},
    editReply: async (payload) => { replies.push(payload); },
    reply: async (payload) => { replies.push(payload); }
  };

  await dailyCommand.execute(interaction, { prisma: {} });
  await guessCommand.execute(interaction, { prisma: {} });

  assert.deepEqual(replies, [
    { content: "Currency can only be used inside a server.", flags: MessageFlags.Ephemeral },
    { content: "Guess can only be played inside a server.", flags: MessageFlags.Ephemeral }
  ]);
});

test("guess command rejects out-of-range input before touching the database", async () => {
  const { guessCommand } = await import("../src/bot/commands/guess.js");
  let response;
  await guessCommand.execute({
    guildId: "12345678901234567",
    user: { id: "user-1" },
    options: { getInteger: () => 6 },
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
  }, { prisma: {} });

  assert.deepEqual(response, {
    content: "Choose a whole number from 1 to 5.",
    flags: MessageFlags.Ephemeral
  });
});

test("global command list includes new economy features and has no duplicate names", () => {
  const names = commands.map((command) => command.data.name);
  assert.ok(names.includes("games"));
  assert.ok(names.includes("profile"));
  assert.ok(names.includes("help"));
  assert.equal(names.length, new Set(names).size);
  assert.ok(names.includes("work"));
  assert.ok(names.includes("ask"));
  assert.ok(names.includes("contracts"));
  assert.ok(names.includes("achievements"));
  assert.ok(names.includes("vault"));
  assert.ok(names.includes("coinflip"));
  assert.ok(names.includes("config"));
  assert.ok(names.includes("autoresponder"));
  assert.ok(names.includes("perks"));
  assert.ok(names.includes("titles"));
  assert.equal(names.length, 33);
  assert.ok(names.includes("rep"));
  assert.ok(names.includes("collections"));
  assert.ok(names.includes("setup"));
  assert.ok(names.includes("pet"));
  assert.ok(names.includes("reminders"));
});

test("shop category select and pagination preserve the selected category", async () => {
  const prisma = {
    currencyPurchase: { findMany: async () => [] },
    currencyAccount: { findUnique: async () => ({ balance: 1200, gemBalance: 7 }) }
  };
  let updated;
  const interaction = {
    customId: "avero|user-1|shop_category",
    user: { id: "user-1" },
    guildId: "12345678901234567",
    values: ["gems"],
    isStringSelectMenu: () => true,
    reply: async (payload) => { throw new Error("Unexpected reply: " + payload.content); },
    update: async (payload) => { updated = payload; }
  };
  await handleGameComponent(interaction, { prisma });
  let panel = updated.components[0].toJSON();
  let text = panelText(updated);
  assert.match(text, /Aurora Frame/);
  assert.doesNotMatch(text, /Circuit Vanguard/);
  assert.ok(panel.components.some((component) => component.type === 1 && component.components.some((child) => child.type === 3 && child.options.some((option) => option.value === "gems" && option.default))));

  interaction.customId = "avero|user-1|shop_page|all:1";
  interaction.isStringSelectMenu = () => false;
  await handleGameComponent(interaction, { prisma });
  panel = updated.components[0].toJSON();
  const pageButtons = panel.components.filter((component) => component.type === 1).flatMap((row) => row.components);
  assert.ok(pageButtons.some((button) => button.custom_id === "avero|user-1|shop_page|all:0"));
});

test("legacy Guess, Coinflip, and RPS rounds do not award coins while currency is paused", async () => {
  const ledger = [];
  const prisma = {
    currencyTransaction: {
      create: async ({ data }) => { ledger.push(data); return data; }
    },
    $transaction: async () => {
      throw new Error("A paused game must not attempt a currency reward transaction.");
    }
  };

  await runCoinflip(prisma, "12345678901234567", "heads", "user-1", false);
  await runRps(prisma, "12345678901234567", "rock", "user-1", false);
  await handleGameComponent({
    customId: "avero|user-1|guess|1",
    user: { id: "user-1" },
    guildId: "12345678901234567",
    update: async () => {},
    reply: async (payload) => { throw new Error("Unexpected reply: " + payload.content); }
  }, { prisma, settings: { gamesEnabled: true, currencyEnabled: false } });

  assert.equal(ledger.length, 3);
  assert.ok(ledger.every((entry) => entry.amount === 0));
  assert.ok(ledger.some((entry) => entry.type === "guess_win_play" || entry.type === "guess_loss"));
  assert.ok(ledger.some((entry) => ["coinflip_win", "coinflip_loss"].includes(entry.type)));
  assert.ok(ledger.some((entry) => ["rps_win", "rps_loss", "rps_tie"].includes(entry.type)));
});

test("new mini-games remain playable but do not award coins while server currency is paused", async () => {
  for (const scenario of [
    { action: "mine_pick", arg: "session-1:0", gameId: "mine", payload: { oreByTile: ["gold", ...Array(24).fill(null)], revealed: Array(25).fill(false) }, activityType: "mine_play" },
    { action: "pick3", arg: "session-2:1", gameId: "pick3", payload: { star: 1 }, activityType: "pick3_play" }
  ]) {
    const ledger = [];
    const sessionUpdates = [];
    const prisma = {
      gameSession: {
        findFirst: async () => ({
          id: scenario.gameId === "mine" ? "session-1" : "session-2",
          gameId: scenario.gameId,
          payload: scenario.payload
        })
      },
      $transaction: async (callback) => callback({
        gameSession: {
          updateMany: async (args) => { sessionUpdates.push(args); return { count: 1 }; }
        },
        currencyTransaction: {
          create: async (args) => { ledger.push(args.data); return args.data; }
        }
      })
    };
    let response;
    await handleGameComponent({
      customId: "avero|user-1|" + scenario.action + "|" + scenario.arg,
      user: { id: "user-1" },
      guildId: "12345678901234567",
      update: async (payload) => { response = payload; },
      reply: async (payload) => { throw new Error("Unexpected reply: " + payload.content); }
    }, { prisma, settings: { gamesEnabled: true, currencyEnabled: false } });

    assert.match(panelText(response), /Currency rewards are paused/);
    assert.equal(sessionUpdates.length, 1);
    assert.equal(sessionUpdates[0].data.status, "completed");
    assert.deepEqual(ledger.map((entry) => entry.type), [scenario.activityType]);
    assert.equal(ledger[0].amount, 0);
  }
});

test("games hub uses a compact text-only Components V2 panel with all game controls", () => {
  const response = renderGames("user-1");
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  assert.equal(response.files, undefined);
  const panel = response.components[0].toJSON();
  assert.equal(panel.components.some((component) => component.type === 12), false);
  const text = panel.components.filter((component) => component.type === 10).map((component) => component.content).join("\n");
  assert.match(text, /AVERO \/ GAMES/);
  assert.match(text, /Guess/);
  assert.match(text, /Vault/);
  assert.match(text, /Coinflip/);
  assert.match(text, /Free games · no wagers/);
  assert.doesNotMatch(text, /one code attempt per UTC day/);
  const rows = panel.components.filter((component) => component.type === 1);
  assert.equal(rows.length, 3);
  assert.equal(rows.reduce((count, row) => count + row.components.length, 0), 14);
});

test("help command groups the real commands into a compact Components V2 panel", async () => {
  let response;
  await helpCommand.execute({
    id: "interaction-1",
    token: "token-1",
    client: { rest: { post: async (_route, { body }) => { response = body.data; } } }
  });
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  const text = panelText(response);
  assert.match(text, /Avero commands/);
  assert.match(text, /collections/);
  assert.ok(text.includes("/balance"));
  assert.match(text, /\/leaderboard/);
  assert.match(text, /achievements/);
  assert.match(text, /vault/);
  assert.match(text, /Administrator or assigned staff role/);
});

test("profile command combines wallet and collection data", async () => {
  let response;
  const callOrder = [];
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 1250 }) },
    currencyPurchase: { findMany: async () => [{ itemId: "neon_badge" }] },
    memberProfile: { findUnique: async () => null },
    memberTitle: { findMany: async () => [], upsert: async ({ create }) => create },
    currencyTransaction: { groupBy: async () => [] }
  };
  await profileCommand.execute({
    guildId: "12345678901234567",
    guild: { name: "Test Server" },
    user: { id: "22345678901234567", username: "Ada", displayAvatarURL: () => null },
    options: { getUser: () => null },
    deferReply: async ({ flags }) => { callOrder.push("ack"); assert.equal(flags, MessageFlags.IsComponentsV2); },
    editReply: async (payload) => { callOrder.push("edit"); response = payload; }
  }, { prisma });

  assert.deepEqual(callOrder, ["ack", "edit"]);
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  const text = panelText(response);
  assert.match(text, /<@22345678901234567>/);
  assert.doesNotMatch(text, /Title|Frame/);
  assert.equal(response.files.length, 1);
  assert.deepEqual(response.files.map((file) => file.name), ["profile-card.png"]);
  assert.ok(response.components[0].toJSON().components.some((component) => component.type === 12));
  const selectorRows = response.components[0].toJSON().components.filter((component) => component.type === 1);
  assert.equal(selectorRows.length, 0);
  assert.equal(selectorRows.length, 0);
});


test("profile lists achievement badges and displays the selected enamel icons beside the username", async () => {
  let response;
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 250, dailyStreak: 0 }) },
    currencyPurchase: { findMany: async () => [] },
    memberProfile: { findUnique: async () => ({ profileShowcaseBadgeIds: ["badge_first_shift", "badge_regular"] }) },
    memberTitle: { findMany: async () => [
      { titleId: "badge_first_shift", source: "achievement_badge" },
      { titleId: "badge_regular", source: "achievement_badge" }
    ] },
    currencyTransaction: { groupBy: async () => [] }
  };
  await profileCommand.execute({
    guildId: "12345678901234567",
    guild: { name: "Test Server" },
    user: { id: "22345678901234567", username: "Ada", displayAvatarURL: () => null },
    options: { getUser: () => null },
    deferReply: async () => {},
    editReply: async (payload) => { response = payload; }
  }, { prisma });
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  assert.equal(response.files.length, 1);
  assert.equal(response.files[0].name, "profile-card.png");
  assert.match(panelText(response), /🌱/);
  assert.match(panelText(response), /🕹️/);
  assert.doesNotMatch(panelText(response), /Circuit Vanguard|Archive Key/);
});

test("profile renders the selected achievement badge beside the username", async () => {
  let response;
  const prisma = {
    currencyAccount: { findUnique: async () => ({ balance: 250, dailyStreak: 0 }) },
    currencyPurchase: { findMany: async () => [] },
    guildMemberProgress: { findUnique: async () => null },
    memberProfile: { findUnique: async () => ({ profileShowcaseBadgeIds: ["badge_first_shift"] }) },
    memberTitle: { findMany: async () => [{ titleId: "badge_first_shift", source: "achievement_badge" }] },
    currencyTransaction: { groupBy: async () => [] }
  };
  await profileCommand.execute({
    guildId: "12345678901234567",
    guild: { name: "Test Server" },
    user: { id: "22345678901234567", username: "Ada", displayAvatarURL: () => null },
    options: { getUser: () => null },
    deferReply: async () => {},
    editReply: async (payload) => { response = payload; }
  }, { prisma });
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  assert.equal(response.files.length, 1);
  assert.equal(response.files[0].name, "profile-card.png");
  assert.match(panelText(response), /🌱/);
});

test("profile editor selections persist and refresh accent, banner, frame, decoration, title, and badges", async () => {
  let profile = { profileAccentColor: 0x8b7cff, profileBanner: "midnight", profileShowcaseBadgeIds: [] };
  const ownedIds = new Set(["halo_ring", "aurora_frame"]); 
  const titleRows = new Map([
    ["lobby_menace", { titleId: "lobby_menace", source: "milestone" }],
    ["badge_first_shift", { titleId: "badge_first_shift", source: "achievement_badge" }]
  ]);
  const prisma = {
    $transaction: async (callback) => callback(prisma),
    currencyAccount: { findUnique: async () => ({ balance: 250, dailyStreak: 2 }) },
    currencyPurchase: {
      findMany: async () => [...ownedIds].map((itemId) => ({ itemId })),
      findUnique: async ({ where }) => ownedIds.has(where.guildId_userId_itemId.itemId) ? { itemId: where.guildId_userId_itemId.itemId } : null
    },
    currencyTransaction: { groupBy: async () => [] },
    guildMemberProgress: { findUnique: async () => null },
    memberProfile: {
      findUnique: async () => profile,
      upsert: async ({ create, update }) => { profile = { ...create, ...profile, ...update }; return profile; }
    },
    memberTitle: {
      findMany: async () => [...titleRows.values()],
      findUnique: async ({ where }) => titleRows.get(where.guildId_userId_titleId.titleId) ?? null,
      create: async ({ data }) => { titleRows.set(data.titleId, data); return data; },
      upsert: async ({ create }) => { titleRows.set(create.titleId, create); return create; }
    }
  };
  const user = { id: "22345678901234567", username: "Ada", globalName: "Ada", displayAvatarURL: () => null };
  const selections = [
    ["profile_accent_select", ["4380357"], () => assert.equal(profile.profileAccentColor, 0x42d6c5)],
    ["profile_banner_select", ["aurora"], () => { assert.equal(profile.profileBanner, "aurora"); assert.equal(profile.profileBannerImage, null); }],
    ["profile_style_select", ["frame:aurora_frame"], () => assert.equal(profile.equippedFrameItemId, "aurora_frame")],
    ["profile_style_select", ["deco:halo_ring"], () => assert.equal(profile.equippedAvatarDecorationId, "halo_ring")],
    ["profile_title_select", ["lobby_menace"], () => assert.equal(profile.equippedTitleId, "lobby_menace")],
    ["profile_badges_select", ["badge_first_shift"], () => assert.deepEqual(profile.profileShowcaseBadgeIds, ["badge_first_shift"])],
    ["profile_badges_select", [], () => assert.deepEqual(profile.profileShowcaseBadgeIds, [])]
  ];
  for (const [action, values, verify] of selections) {
    let response;
    const handled = await handleGameComponent({
      customId: "avero|22345678901234567|" + action,
      user,
      guildId: "12345678901234567",
      values,
      isStringSelectMenu: () => true,
      update: async (payload) => { response = payload; },
      deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
    }, { prisma });
    assert.equal(handled, true);
    verify();
    const hasEquippedCosmetic = Boolean(profile.equippedFrameItemId || profile.equippedAvatarDecorationId);
    assert.equal(response.files[0].name, hasEquippedCosmetic ? "profile-card.gif" : "profile-card.png");
    assert.deepEqual(response.attachments, []);
  }
});

test("daily Vault button opens the current puzzle clues from the games hub", async () => {
  let response;
  const handled = await handleGameComponent({
    customId: "avero|user-1|vault",
    user: { id: "user-1" },
    guildId: "12345678901234567",
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; },
    update: async (payload) => { response = payload; }
  }, { prisma: {} });
  assert.equal(handled, true);
  const text = panelText(response);
  assert.match(text, /Today's vault is ready/);
  assert.match(text, /Daily three-dial puzzle/);
});


test("daily Vault hub panel explains when currency rewards are paused", async () => {
  let response;
  await handleGameComponent({
    customId: "avero|user-1|vault",
    user: { id: "user-1" },
    guildId: "12345678901234567",
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; },
    update: async (payload) => { response = payload; }
  }, { prisma: {}, settings: { gamesEnabled: true, currencyEnabled: false } });
  assert.match(panelText(response), /Currency rewards are paused/);
  assert.doesNotMatch(panelText(response), /can earn 25 coins/);
});

test("collection atlas panel shows route-linked set progress", async () => {
  const response = await renderCollectionSets({
    currencyPurchase: {
      findMany: async () => [
        { itemId: "archive_key" },
        { itemId: "library_card" },
        { itemId: "field_notebook" }
      ]
    },
    currencyTransaction: { groupBy: async () => [] },
    currencyAccount: { findUnique: async () => ({ dailyStreak: 0 }) },
    memberTitle: {
      findMany: async () => [],
      findUnique: async () => null,
      create: async ({ data }) => data,
      upsert: async ({ create }) => create
    }
  }, "12345678901234567", "user-1");
  const text = panelText(response);
  assert.match(text, /The Collection Atlas/);
  assert.match(text, /1 \/ 3 themed sets completed/);
  assert.match(text, /The Archive Protocol/);
  assert.match(text, /Archive Keeper · Unlocked/);
  assert.match(text, /Neon Circuit/);
});

test("collection atlas button opens the member's set progress", async () => {
  let response;
  const handled = await handleGameComponent({
    customId: "avero|user-1|collections",
    user: { id: "user-1" },
    guildId: "12345678901234567",
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; },
    update: async (payload) => { response = payload; }
  }, {
    prisma: {
      currencyPurchase: { findMany: async () => [{ itemId: "moonlit_token" }] },
      currencyTransaction: { groupBy: async () => [] },
      currencyAccount: { findUnique: async () => ({ dailyStreak: 0 }) },
      memberTitle: { findMany: async () => [], upsert: async ({ create }) => create }
    }
  });
  assert.equal(handled, true);
  assert.match(panelText(response), /Moonlit Relics/);
  assert.match(panelText(response), /Moonlit Curator/);
});



test("inventory renders globally unique component IDs on empty and populated pages", async () => {
  for (const itemIds of [
    [],
    ["neon_badge", "vault_badge", "starlight_badge", "moonlit_token", "prism_crown", "avero_relic"]
  ]) {
    const response = await renderInventory({
      currencyPurchase: {
        findMany: async () => itemIds.map((itemId) => ({ itemId }))
      }
    }, "12345678901234567", "user-1");
    const panel = response.components[0].toJSON();
    const customIds = panel.components
      .filter((component) => component.type === 1)
      .flatMap((row) => row.components.map((component) => component.custom_id));
    assert.equal(customIds.length, new Set(customIds).size);
  }
});

test("shared Components V2 panel rejects duplicate custom IDs before Discord receives them", async () => {
  const { createGamePanel } = await import("../src/bot/game-ui.js");
  assert.throws(() => createGamePanel({
    title: "Duplicate test",
    description: "Test",
    buttons: [
      { customId: "same-id", label: "First" },
      { customId: "same-id", label: "Second" }
    ]
  }), /duplicate interactive component IDs/i);
});

test("component IDs reject malformed namespaces and unexpected extra segments", () => {
  assert.equal(readComponentId("avero|user-1"), null);
  assert.equal(readComponentId("other|user-1|shop"), null);
  assert.equal(readComponentId("avero|user-1|shop|page|extra"), null);
  assert.deepEqual(readComponentId("avero|user-1|shop_page|2"), {
    userId: "user-1",
    action: "shop_page",
    arg: "2"
  });
});

test("malformed, stale, and unknown game controls receive a private fallback response", async () => {
  for (const customId of [
    "avero|user-1",
    "avero|user-1|unknown_action",
    "avero|user-1|shop_page|not-a-page",
    "avero|user-1|titles_page|999999",
    "avero|user-1|collections_page|not-a-page",
    "avero|user-1|inventory|-1"
  ]) {
    let response;
    const handled = await handleGameComponent({
      customId,
      user: { id: "user-1" },
      guildId: "12345678901234567",
      deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
    }, { prisma: {} });

    assert.equal(handled, true, customId);
    assert.deepEqual(response, {
      content: "That Avero control is no longer available. Run the command again to open a fresh panel.",
      flags: MessageFlags.Ephemeral
    }, customId);
  }
});

test("setup command reports channel permissions, feature status and first steps privately", async () => {
  let response;
  let deferredOptions;
  const granted = new Set([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
  await setupCommand.execute({
    appPermissions: { has: (permission) => granted.has(permission) },
    deferReply: async (options) => { deferredOptions = options; },
    editReply: async (payload) => { response = payload; },
    reply: async (payload) => { response = payload; }
  }, {
    settings: { gamesEnabled: true, currencyEnabled: false }
  });
  assert.equal(deferredOptions.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
  const text = panelText(response);
  assert.match(text, /Server setup/);
  assert.ok(text.includes("/games"));
  assert.ok(text.includes("/daily"));
  assert.match(text, /Administrator or assigned \/config staff role required/);
  assert.match(text, /View Channel/);
  assert.match(text, /Send Messages/);
  assert.match(text, /Embed Links.*needed/);
  assert.match(text, /Games.*Ready/);
  assert.match(text, /Currency.*Paused/);
  assert.match(text, /Message Content Intent/);
  assert.doesNotMatch(text, /Voice State Intent|activity board|leaderboard/i);
});


test("title purchases return a compact ephemeral Components V2 panel", async () => {
  const { titlesCommand } = await import("../src/bot/commands/titles.js");
  let response;
  const account = { balance: 10000 };
  const tx = {
    currencyAccount: {
      upsert: async () => account,
      findUnique: async () => ({ ...account }),
      updateMany: async ({ data }) => {
        account.balance -= data.balance.decrement;
        return { count: 1 };
      }
    },
    memberTitle: {
      findUnique: async () => null,
      create: async ({ data }) => data
    },
    currencyTransaction: { create: async () => ({}) }
  };
  const prisma = { $transaction: async (callback) => callback(tx) };
  await titlesCommand.execute({
    guildId: "12345678901234567",
    user: { id: "user-1" },
    options: {
      getString: (name) => name === "action" ? "buy" : "main_character"
    },
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
  }, { prisma });

  assert.equal(response.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
  const panel = response.components[0].toJSON();
  assert.equal(panel.type, 17);
  const text = panel.components.filter((component) => component.type === 10).map((component) => component.content).join("\n");
  assert.match(text, /Title shop/);
  assert.match(text, /Main Character/);
  assert.match(text, /2,500 coins/);
  assert.equal(response.embeds, undefined);
});

test("config dashboard keeps every compact control inside its matching collapsible section", () => {
  const settings = {
    gamesEnabled: true, currencyEnabled: true, dailyReward: 100,
    workMinReward: 20, workMaxReward: 80, boosterRoleId: null,
    funderRoleId: null, voterRoleId: null, profileName: null,
    profileBio: null, profileTheme: "mono"
  };
  const payload = buildConfigPanel(settings, "Test Server");
  assert.equal(payload.flags, MessageFlags.IsComponentsV2);
  const panel = payload.components[0].toJSON?.() ?? payload.components[0];
  assert.equal(panel.type, 17);
  assert.equal(panel.accent_color, THEME.colors.primary);
  const collapsible = panel.components.find((component) => component.type === 24);
  assert.ok(collapsible);
  assert.equal(collapsible.items.length, 7);
  assert.ok(panel.components.every((component) => component.type !== 1));
  const controls = collapsible.items.flatMap((item) => item.components)
    .filter((component) => component.type === 1)
    .flatMap((row) => row.components);
  assert.equal(controls.length, 16);
  assert.ok(collapsible.items.flatMap((item) => item.components).filter((component) => component.type === 1).every((row) => row.components.length <= 5));
  assert.equal(new Set(controls.map((button) => button.custom_id)).size, 16);
  assert.ok(controls.every((button) => button.style === 1 || button.style === 2));
  assert.equal(controls.find((button) => button.custom_id === "avero-config|intro")?.style, 1);
  assert.ok(controls.some((button) => button.custom_id === "avero-config|creator-boost"));
  assert.ok(controls.some((button) => button.custom_id === "avero-config|diagnostics"));
  assert.ok(controls.some((button) => button.custom_id === "avero-config|live-boards"));
  assert.ok(controls.some((button) => button.custom_id === "avero-config|theme|mono"));
});


test("Creator Boost config panel displays server-specific channels and reviewer roles", () => {
  const payload = buildCreatorBoostConfigPanel({
    creatorBoostSettings: {
      enabled: false,
      applicationChannelId: "12345678901234567",
      showcaseChannelId: "12345678901234568",
      reviewerRoleIds: ["12345678901234569", "12345678901234570"]
    }
  }, "Test Server");
  const panel = payload.components[0].toJSON();
  const text = JSON.stringify(panel);
  assert.match(text, /Creator Boost settings/);
  assert.match(text, /Paused/);
  assert.match(text, /12345678901234567/);
  assert.match(text, /12345678901234568/);
  assert.match(text, /12345678901234569/);
  assert.match(text, /12345678901234570/);
  assert.ok(panel.components.some((component) => component.type === 1 && component.components.some((button) => button.custom_id === "avero-config|creator-boost-reviewers")));
  const controls = panel.components.flatMap((component) => component.components ?? []).map((component) => component.custom_id);
  assert.ok(controls.includes("avero-config|creator-boost-overview"));
  assert.ok(controls.includes("avero-config|creator-boost-milestones"));
  assert.ok(controls.includes("avero-config|creator-boost-revoke"));
});
 
test("Creator Boost slash commands contain creator-facing actions only", () => {
  const subcommands = creatorCommand.data.options.map((option) => option.name);
  assert.deepEqual(subcommands, ["apply", "status", "withdraw", "submit", "dashboard", "leaderboard", "privacy", "connect", "disconnect"]);
  assert.ok(!subcommands.some((name) => ["overview", "milestones", "set-milestone", "revoke-reward"].includes(name)));

});

test("profile bio modal cannot bypass a currency pause applied after opening the editor", async () => {
  let response;
  const prisma = new Proxy({}, { get() { throw new Error("Paused profile customization must not write to the database."); } });
  const handled = await handleProfileBioModal({
    customId: "avero-profile-bio|user-1",
    user: { id: "user-1" },
    fields: { getTextInputValue: () => "Updated bio" },
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
  }, prisma, { currencyEnabled: false });
  assert.equal(handled, true);
  assert.deepEqual(response, {
    content: "Currency is paused by this server's admins. Profile customization is unavailable right now.",
    flags: MessageFlags.Ephemeral
  });
});


test("profile command blocks bio and banner edits while currency is paused but leaves viewing available", async () => {
  let response;
  const prisma = new Proxy({}, { get() { throw new Error("Paused profile edits must not access the database."); } });
  await profileEditCommand.execute({
    guildId: "guild-1", user: { id: "user-1" },
    options: { getUser: () => null, getAttachment: () => null, getString: () => "New bio" },
    deferReply: async () => {},
      editReply: async (payload) => { response = payload; },
      deferReply: async () => {}, editReply: async (payload) => { response = payload; }, reply: async (payload) => { response = payload; }
  }, { prisma, settings: { currencyEnabled: false } });
  assert.deepEqual(response, {
    content: "Currency is paused by this server's admins. Profile customization is unavailable right now.",
    flags: MessageFlags.Ephemeral
  });
});


test("acknowledged Components V2 game updates edit the original response instead of following up", async () => {
  let deferred = 0;
  let edited;
  let followedUp = 0;
  const interaction = {
    deferred: false,
    replied: false,
    message: { flags: { has: (flag) => flag === MessageFlags.IsComponentsV2 } },
    deferUpdate: async () => { deferred += 1; interaction.deferred = true; },
    editReply: async (payload) => { edited = payload; },
    followUp: async () => { followedUp += 1; }
  };

  const acknowledged = await acknowledgeComponentUpdate(interaction);
  await acknowledged.update({
    flags: MessageFlags.IsComponentsV2,
    components: [{ type: 17 }],
    files: [],
    attachments: []
  });

  assert.equal(deferred, 1);
  assert.equal(followedUp, 0);
  assert.equal(edited.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(edited.components, [{ type: 17 }]);
  assert.equal(edited.content, null);
  assert.deepEqual(edited.embeds, []);
  assert.deepEqual(edited.attachments, []);
});
