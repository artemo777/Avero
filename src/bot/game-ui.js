import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags,
  SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, StringSelectMenuBuilder, TextDisplayBuilder, ThumbnailBuilder
} from "discord.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { randomInt } from "node:crypto";
import { checkPatternChoice, createPatternSequence, PATTERN_SYMBOLS, renderPatternCard } from "./pattern-forge.js";
import { resolveMineTurn, MINE_SIZE, ORE_VALUES } from "./mine-core.js";
import { createGameSession, getActiveGameSession, completeGameSession, settleGameSessionReward } from "../db/game-session-repository.js";
import { THEME } from "../../averoui/theme.js";
import { heading, subtext } from "../../averoui/markdown.js";
import { getAssetSymbol, getCollectibleAssetId, getRarityAssetId } from "../../averoui/assets.js";
import { getServerEmoji, getFlaticonEmoji } from "../../averoui/server-emojis.js";
import { renderRegisteredAsset } from "../../averoui/render-asset.js";
import { awardGameReward, claimDailyReward, claimScavengeReward, getCurrencyAccount, getCurrencyPurchases, getCurrencyStats, purchaseCurrencyItem, recordGuessResult, recordGameResult } from "../db/currency-repository.js";
import { equipProfileBadge, equipProfileFrame, getMemberProfile, unequipProfileBadge, unequipProfileFrame, updateProfileCustomization } from "../db/member-repository.js";
import { renderProfilePayload, showProfileBioModal, PROFILE_ACCENTS, PROFILE_DECORATIONS, PROFILE_FRAME_IDS } from "./commands/profile.js";
import { PROFILE_BANNERS, renderProfileCard, renderAnimatedProfileCard } from "../../averoui/profile-card.js";
import { runJobShift } from "../db/work-repository.js";
import { SHOP_ITEMS, SHOP_CATEGORIES, getWeeklyFeaturedItems } from "./shop-catalog.js";
import { WORK_JOBS } from "./work-catalog.js";
import { buildCollectionSetProgress } from "./collection-sets.js";
import { getMemberTitles, unlockMemberTitle } from "../db/title-repository.js";
import { ACHIEVEMENT_BADGES, syncAchievementBadges } from "./achievement-badges.js";
import { TITLE_CATALOG } from "./title-catalog.js";
import { createVaultChallenge } from "./vault-puzzle.js";
import { renderAchievementsPage } from "./commands/achievements.js";
import { renderTitlesPage } from "./commands/titles.js";
import { equipMemberTitle } from "../db/title-repository.js";
import {
  DAILY_REWARD, DAILY_COOLDOWN_MS, SCAVENGE_COOLDOWN_MS,
  SCAVENGE_REWARD_MIN, SCAVENGE_REWARD_MAX,
  GUESS_REWARD, GUESS_REWARD_COOLDOWN_MS
} from "./economy-rules.js";
export const SCAVENGE_ROUTES = Object.freeze([
  Object.freeze({
    id: "archive",
    name: "Old Server Archive",
    description: "Explore dusty message logs and forgotten community keepsakes.",
    items: Object.freeze([{ id: "archive_key", weight: 45 }, { id: "field_notebook", weight: 35 }, { id: "library_card", weight: 20 }])
  }),
  Object.freeze({
    id: "plaza",
    name: "Neon Plaza",
    description: "Check the bright stalls and tucked-away corners of the city hub.",
    items: Object.freeze([{ id: "prism_crown", weight: 40 }, { id: "aurora_frame", weight: 35 }, { id: "starlight_frame", weight: 25 }])
  }),
  Object.freeze({
    id: "garden",
    name: "Moonlit Garden",
    description: "Follow the lantern path and look for rare celestial keepsakes.",
    items: Object.freeze([{ id: "moonlit_token", weight: 50 }, { id: "nebula_cape", weight: 30 }, { id: "hourglass", weight: 20 }])
  })
]);
export function getScavengeDropChance(ownedTools = []) {
  const tools = ownedTools instanceof Set ? ownedTools : new Set(ownedTools);
  return tools.has("lucky_compass") ? 18 : 12;
}
export function buildScavengeSearchPool(route, ownedTools = []) {
  if (!route || !Array.isArray(route.items)) throw new TypeError("A valid expedition route is required.");
  const tools = ownedTools instanceof Set ? ownedTools : new Set(ownedTools);
  const pool = route.items.map((entry) => ({ ...entry }));
  if (tools.has("library_card")) pool.push(
    { id: "crystal_horns", weight: 6 }, { id: "celestial_rings", weight: 3 }, { id: "comet_trail", weight: 2 }
  );
  if (tools.has("starlight_compass")) {
    for (const entry of pool) {
      const found = SHOP_ITEMS.find((candidate) => candidate.id === entry.id);
      if (["EPIC", "LEGENDARY", "MYTHIC"].includes(found?.rarity)) entry.weight = Math.ceil(entry.weight * 1.5);
    }
  }
  return pool;
}
const WORK_TASKS = Object.freeze(["Sorted the community archive", "Designed a tiny server banner", "Helped organize the event board", "Delivered a stack of digital mail", "Tidied the Avero workshop"]);
const CHOICES = Object.freeze(["rock", "paper", "scissors"]);
const BEATS = Object.freeze({ rock: "scissors", paper: "rock", scissors: "paper" });
const LABELS = Object.freeze({ rock: "Rock", paper: "Paper", scissors: "Scissors" });

const AVATAR_DECORATION_IDS = new Set(PROFILE_DECORATIONS);
function uiEmoji(purpose, fallback) {
  return getServerEmoji(purpose, fallback);
}
function flaticonEmoji(name, fallback = "") {
  return getFlaticonEmoji(name, fallback);
}
function collectibleButtonEmoji(itemId) {
  const emojis = { neon_badge: "verified-badge", vault_badge: "key", starlight_badge: "star", moonlit_token: "sparkle-cluster", prism_crown: "award", avero_relic: "trophy" };
  const item = SHOP_ITEMS.find((candidate) => candidate.id === itemId);
  return emojis[itemId] ? flaticonEmoji(emojis[itemId], item?.icon ?? "🏅") : (item?.icon ?? "🏅");
}
function collectibleIcon(item) {
  const icons = { neon_badge: "verified-badge", vault_badge: "key", starlight_badge: "star", moonlit_token: "sparkle-cluster", prism_crown: "award", avero_relic: "trophy" };
  const icon = icons[item?.id] ? flaticonEmoji(icons[item.id], item?.icon ?? "") : (item?.icon ?? "");
  return getAssetSymbol(getRarityAssetId(item?.rarity)) + " " + icon;
}

export function componentId(userId, action, arg = "") {
  return ["avero", userId, action, arg].filter((part) => part !== "").join("|");
}
export function readComponentId(customId) {
  if (typeof customId !== "string") return null;
  const parts = customId.split("|");
  if (parts.length < 3 || parts.length > 4) return null;
  const [namespace, userId, action, arg] = parts;
  if (namespace !== "avero" || !userId || !action) return null;
  return { userId, action, arg };
}
function countDiscordComponents(node) {
  if (!node || typeof node !== "object") return 0;
  let count = 1;
  if (Array.isArray(node.components)) {
    for (const child of node.components) count += countDiscordComponents(child);
  }
  if (node.accessory) count += countDiscordComponents(node.accessory);
  return count;
}
function validateGamePanelPayload(payload) {
  const children = payload.components?.[0]?.components;
  if (!Array.isArray(children) || children.length > 10) {
    throw new RangeError("Avero Components V2 containers may contain no more than 10 direct child components.");
  }
  const total = countDiscordComponents(payload.components?.[0]);
  if (total > 40) throw new RangeError("Avero Components V2 messages may contain no more than 40 components.");
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.type === 10 && (typeof node.content !== "string" || node.content.length > 4000)) {
      throw new RangeError("Avero text displays must contain no more than 4,000 characters.");
    }
    if (node.type === 1 && (!Array.isArray(node.components) || node.components.length < 1 || node.components.length > 5)) {
      throw new RangeError("Avero action rows must contain between 1 and 5 components.");
    }
    for (const child of node.components ?? []) visit(child);
    if (node.accessory) visit(node.accessory);
  };
  visit(payload.components[0]);
  return payload;
}
export function createGamePanel({ title, description, sections = [], sectionButtons = [], sectionThumbnails = [], footer = "AVERO • GAMES & COINS", eyebrow = "GAMES & COINS", color = THEME.colors.primary, buttons = [], selectMenus = [], separators = false }) {
  for (const [name, value] of Object.entries({ sections, sectionButtons, sectionThumbnails, buttons, selectMenus })) {
    if (!Array.isArray(value)) throw new TypeError("Avero panel " + name + " must be an array.");
  }
  if (typeof title !== "string" || !title.trim() || typeof description !== "string") {
    throw new TypeError("Avero panel title and description must be strings, and title cannot be empty.");
  }
  if (sections.some((section) => typeof section !== "string")) {
    throw new TypeError("Avero panel sections must contain only text.");
  }
  if (sectionButtons.length > sections.length || sectionThumbnails.length > sections.length) {
    throw new RangeError("Avero section buttons and thumbnails must correspond to an existing section.");
  }
  if (buttons.some((button) => !button || typeof button !== "object" || Array.isArray(button))) {
    throw new TypeError("Avero panel buttons must be objects.");
  }
  const selectTypes = new Set([3, 5, 6, 7, 8]);
  if (selectMenus.some((row) => {
    const value = typeof row?.toJSON === "function" ? row.toJSON() : row;
    return !value || value.type !== 1 || !Array.isArray(value.components) ||
      value.components.length !== 1 || !selectTypes.has(value.components[0]?.type);
  })) {
    throw new TypeError("Each Avero select menu must contain one select component in its own Action Row.");
  }
  for (const [index, sectionButton] of sectionButtons.entries()) {
    if (sectionButton !== undefined && sectionButton !== null && !Array.isArray(sectionButton) &&
        (typeof sectionButton !== "object" || Array.isArray(sectionButton))) {
      throw new TypeError("Section button " + (index + 1) + " must be a button object or button row.");
    }
    if (Array.isArray(sectionButton)) {
      if (sectionButton.length < 1 || sectionButton.length > 5) {
        throw new RangeError("Section button rows must contain between 1 and 5 buttons (section " + (index + 1) + ").");
      }
      if (sectionButton.some((button) => !button || typeof button !== "object" || Array.isArray(button))) {
        throw new TypeError("Section button rows must contain button objects (section " + (index + 1) + ").");
      }
    }
  }
  const customIds = [...sectionButtons.flat(), ...buttons].map((entry) => entry?.customId).filter(Boolean)
    .concat(selectMenus.flatMap((row) => {
      const value = typeof row?.toJSON === "function" ? row.toJSON() : row;
      return value.components.map((component) => component.custom_id).filter(Boolean);
    }));
  if (new Set(customIds).size !== customIds.length) {
    throw new RangeError("Avero panel contains duplicate interactive component IDs.");
  }
  const container = new ContainerBuilder().setAccentColor(color);
  let lastTextDisplay = null;
  const breakTextRun = () => { lastTextDisplay = null; };
  const addTextDisplay = (content) => {
    if (typeof content !== "string" || content.length > 4000) {
      throw new RangeError("Avero text displays must contain no more than 4,000 characters.");
    }
    if (lastTextDisplay && (lastTextDisplay.data.content.length + 2 + content.length) <= 4000) {
      lastTextDisplay.setContent(lastTextDisplay.data.content + "\n\n" + content);
      return;
    }
    lastTextDisplay = new TextDisplayBuilder().setContent(content);
    container.addTextDisplayComponents(lastTextDisplay);
  };
  addTextDisplay(subtext("AVERO / " + eyebrow) + "\n" + heading(title, 2) + "\n\n" + description);
  if ((separators === true || separators === "before-sections") && (sections.length || buttons.length)) {
    breakTextRun();
    container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  }
  for (const [index, section] of sections.entries()) {
    const thumbnail = sectionThumbnails[index];
    const sectionButton = sectionButtons[index];
    const makeButton = (entry) => {
      const builder = new ButtonBuilder().setCustomId(entry.customId).setLabel(entry.label).setStyle(entry.style ?? ButtonStyle.Secondary);
      const emoji = safeComponentEmoji(entry.emoji);
      if (emoji) builder.setEmoji(emoji);
      if (entry.disabled) builder.setDisabled(true);
      return builder;
    };
    if (thumbnail || (sectionButton && !Array.isArray(sectionButton))) {
      breakTextRun();
      const sectionBuilder = new SectionBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(section));
      if (thumbnail) sectionBuilder.setThumbnailAccessory(new ThumbnailBuilder().setURL("attachment://" + thumbnail));
      if (sectionButton && !Array.isArray(sectionButton)) sectionBuilder.setButtonAccessory(makeButton(sectionButton));
      container.addSectionComponents(sectionBuilder);
      breakTextRun();
    } else {
      addTextDisplay(section);
    }
    if (Array.isArray(sectionButton) && sectionButton.length) {
      const row = new ActionRowBuilder().addComponents(sectionButton.map(makeButton));
      container.addActionRowComponents(row);
      breakTextRun();
    }
  }

  if (selectMenus.length) {
    breakTextRun();
    container.addActionRowComponents(...selectMenus);
    breakTextRun();
  }
  for (let index = 0; index < buttons.length; index += 5) {
    const row = new ActionRowBuilder().addComponents(buttons.slice(index, index + 5).map((button) => {
      const builder = new ButtonBuilder().setCustomId(button.customId).setLabel(button.label).setStyle(button.style ?? ButtonStyle.Secondary);
      const emoji = safeComponentEmoji(button.emoji);
      if (emoji) builder.setEmoji(emoji);
      if (button.disabled) builder.setDisabled(true);
      return builder;
    }));
    container.addActionRowComponents(row);
    breakTextRun();
  }
  if (footer) {
    if (separators === true || separators === "before-footer") {
      breakTextRun();
      container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    }
    addTextDisplay(subtext(footer));
  }
  validateGamePanelPayload({ components: [container.toJSON()] });
  return container;
}
export function gamePayload(panel, files = []) {
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [panel],
    ...(files.length ? { files } : {})
  };
}
async function professorArtwork(size = 80) {
  const filename = "avero-professor.png";
  const image = await renderRegisteredAsset("mascot-professor", size);
  return { filename, file: new AttachmentBuilder(image, { name: filename }) };
}
async function collectibleArtwork(items, size = 192, animateCosmetics = false) {
  const files = [];
  const filenames = [];
  for (const [index, item] of items.entries()) {
    const isCosmetic = animateCosmetics && item.category === "cosmetics";
    const isAnimated = isCosmetic && item.animated !== false;
    const filename = "avero-collectible-" + index + (isAnimated ? ".gif" : ".png");
    const previewOptions = {
      username: "Avero Preview", renderScale: 0.25, previewFrames: 2,
      title: item.name, banner: "midnight", frame: AVATAR_DECORATION_IDS.has(item.id) ? null : item.id,
      avatarDecoration: AVATAR_DECORATION_IDS.has(item.id) ? item.id : null,
      accentColor: 0x8b7cff, coins: 1200, collectionCount: 8, gamesPlayed: 24, dailyStreak: 3
    };
    const image = isCosmetic
      ? (isAnimated ? await renderAnimatedProfileCard(previewOptions) : await renderProfileCard(previewOptions))
      : await renderRegisteredAsset(getCollectibleAssetId(item.id, item.category), size);
    filenames.push(filename);
    files.push(new AttachmentBuilder(image, { name: filename }));
  }
  return { filenames, files };
}
function safeComponentEmoji(value) {
  if (typeof value !== "string" || !value) return undefined;
  const glyphFallbacks = {
    "◉": "🪙",
    "avero_coin": "🪙",
    "◇": "💎",
    "⬡": "💎",
    "✧": "✨",
    "✦": "✨",
    "⬢": "🏅",
    "◌": "⏳",
    "◈": "🔹",
    "▣": "🏅",
    "unmapped_icon": "🗺️",
    "◆": "💎"
  };
  // Components use portable Unicode fallbacks rather than server-specific custom emoji IDs.
  const custom = value.match(/^<(a?):([a-zA-Z0-9_]{2,32}):([0-9]{17,20})>$/);
  if (custom) return glyphFallbacks[custom[2]] ?? "🗺️";
  if (value.startsWith("<")) return undefined;
  if (glyphFallbacks[value]) return glyphFallbacks[value];
  const isUnicodeEmoji =
    /\p{Extended_Pictographic}/u.test(value) ||
    /^[#*0-9]\uFE0F?\u20E3$/u.test(value) ||
    /^\p{Regional_Indicator}{2}$/u.test(value);
  return isUnicodeEmoji ? value : undefined;
}
function button(userId, action, label, arg = "", style = ButtonStyle.Secondary, emoji) {
  return { label, customId: componentId(userId, action, arg), style, emoji };
}
function patternForgeRoundPayload(userId, session) {
  const filename = "pattern-forge.png";
  return gamePayload(createGamePanel({
    title: "Pattern Forge",
    eyebrow: "MEMORY CHALLENGE",
    description: "Memorize the sequence, then choose the missing final symbol. Each correct answer adds another step.",
    sections: ["**Round " + session.payload.round + "** · What comes next?"],
    sectionThumbnails: [filename],
    buttons: PATTERN_SYMBOLS.map((symbol, choice) => button(userId, "pattern_pick", symbol, session.id + ":" + choice, ButtonStyle.Primary)),
    footer: "FREE PLAY • NO CURRENCY • GLOBAL LEADERBOARD"
  }), [new AttachmentBuilder(renderPatternCard(session.payload.sequence, session.payload.round), { name: filename })]);
}
function navButtons(userId, includeDaily = false) {
  const buttons = [
    button(userId, "shop", "Shop", "", ButtonStyle.Primary, uiEmoji("shop", "🛍️")),
    button(userId, "inventory", "Inventory", "", ButtonStyle.Secondary, uiEmoji("inventory", "🎒")),
    button(userId, "balance", "Wallet", "", ButtonStyle.Secondary, getAssetSymbol("coin"))
  ];
  buttons.push(button(userId, "work", "Work", "", ButtonStyle.Success, uiEmoji("work", "🧰")));
  buttons.push(button(userId, "scavenge", "Scavenge", "", ButtonStyle.Primary, uiEmoji("scavenge", "🔎")));
  if (includeDaily) buttons.push(button(userId, "daily", "Daily +100", "", ButtonStyle.Success, uiEmoji("daily", "✨")));
  return buttons;
}
export function renderGames(userId) {
  const gameButtons = [
    ...[1, 2, 3, 4, 5].map((number) =>
      button(userId, "guess", "Guess " + number, String(number), ButtonStyle.Primary, uiEmoji("guess", "🎯"))),
    ...CHOICES.map((choice) =>
      button(userId, "rps", LABELS[choice], choice, ButtonStyle.Secondary, uiEmoji(choice, choice === "rock" ? "✊" : choice === "paper" ? "✋" : "✌️"))),
    button(userId, "coinflip", "Heads", "heads", ButtonStyle.Primary, getAssetSymbol("coin")),
    button(userId, "coinflip", "Tails", "tails", ButtonStyle.Secondary, getAssetSymbol("coin")),
    button(userId, "vault", "Daily Vault", "", ButtonStyle.Secondary, uiEmoji("vault", "🔐")),
    button(userId, "pick3_start", "Pick the Star", "", ButtonStyle.Success, "⭐"),
    button(userId, "mine_start", "Mine Tiles", "", ButtonStyle.Success, "⛏️"),
    button(userId, "pattern_start", "Pattern Forge", "", ButtonStyle.Primary, "🧩"),
    button(userId, "collections", "Collection Atlas", "", ButtonStyle.Secondary, uiEmoji("collections", "🗺️"))
  ];
  return gamePayload(createGamePanel({
    title: flaticonEmoji("grid", "🎮") + " Choose your game",
    description: getAssetSymbol("coin") + " **Coinflip** · heads or tails\n" + uiEmoji("guess", "🎯") + " **Guess** · pick 1–5\n" + uiEmoji("rock", "✊") + " **RPS** · choose your move\n" + uiEmoji("vault", "🔐") + " **Vault** · solve the daily code\n⛏️ **Mine Tiles** · uncover a tile for a small reward\n🧩 **Pattern Forge** · remember the symbol sequence\n\n-# Free games · no wagers · eligible wins earn coins with no shared reward cooldown.",
    eyebrow: "GAMES",
    footer: "QUICK PLAY • FREE TO PLAY • COLLECTION ATLAS",
    buttons: gameButtons,
  }));
}
export async function renderBalance(prisma, guildId, userId) {
  const account = await getCurrencyAccount(prisma, guildId, userId);
  const balance = account?.balance ?? 0;
  return gamePayload(createGamePanel({
    title: flaticonEmoji("bank", "◉") + " Your balance",
    eyebrow: "WALLET",
    description: uiEmoji("coin", getAssetSymbol("coin")) + " **" + balance.toLocaleString("en-US") + "** coins  ·  " + uiEmoji("gem-currency", "◆") + " **" + (account?.gemBalance ?? 0).toLocaleString("en-US") + "** gems\n-# Global wallet · virtual currency only",
    sections: [
      [
        "**Earn coins**",
        uiEmoji("daily", "✨") + " /daily · every 24h",
        uiEmoji("work", "🧰") + " /work · every 60m",
        uiEmoji("scavenge", "🧭") + " /scavenge · every 20m",
        uiEmoji("contracts", "📜") + " /contracts · daily goals",
        uiEmoji("game", "🎮") + " /games · free mini-games"
      ].join("\n"),
      "**Earn gems**\n" + uiEmoji("gem-currency", "◆") + " Keep a 7-day daily-claim streak to earn 1 gem for the Gem Shop."
    ],
    footer: "GLOBAL WALLET",
    buttons: navButtons(userId, true),
    separators: true
  }));
}
async function renderShopGridImage(items, owned, page, pageCount) {
  const width = 1200;
  const height = 900;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#071b17");
  background.addColorStop(0.55, "#102a20");
  background.addColorStop(1, "#07130f");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  const columns = 3;
  const cardWidth = 360;
  const cardHeight = 390;
  const gap = 24;
  const left = 24;
  const top = 24;
  for (const [index, item] of items.entries()) {
    const x = left + (index % columns) * (cardWidth + gap);
    const y = top + Math.floor(index / columns) * (cardHeight + gap);
    ctx.fillStyle = "#14271e";
    ctx.strokeStyle = "#31513a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, cardWidth, cardHeight, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#d5c9a6";
    ctx.font = "600 25px sans-serif";
    ctx.textAlign = "center";
    const title = item.name.length > 23 ? item.name.slice(0, 21) + "…" : item.name;
    ctx.fillText(title, x + cardWidth / 2, y + 42);
    ctx.fillStyle = "#65ad78";
    ctx.fillRect(x + 24, y + 58, cardWidth - 48, 5);
    ctx.fillStyle = "#20382a";
    ctx.beginPath();
    ctx.roundRect(x + 24, y + 82, cardWidth - 48, 205, 14);
    ctx.fill();
    try {
      const bytes = await renderRegisteredAsset(getCollectibleAssetId(item.id, item.category), 176);
      const artwork = await loadImage(Buffer.from(bytes));
      const scale = Math.min(160 / artwork.width, 160 / artwork.height);
      const drawWidth = artwork.width * scale;
      const drawHeight = artwork.height * scale;
      ctx.drawImage(artwork, x + (cardWidth - drawWidth) / 2, y + 104 + (160 - drawHeight) / 2, drawWidth, drawHeight);
    } catch {
      ctx.font = "100px sans-serif";
      ctx.fillStyle = "#f4e8c5";
      ctx.fillText(item.icon || "✦", x + cardWidth / 2, y + 220);
    }
    const currency = item.currency === "gems" ? "gems" : "coins";
    const isOwned = owned.has(item.id);
    ctx.fillStyle = "#6dbb75";
    ctx.beginPath();
    ctx.roundRect(x + 24, y + 306, cardWidth - 48, 54, 10);
    ctx.fill();
    ctx.fillStyle = "#102218";
    ctx.font = "700 24px sans-serif";
    ctx.fillText((item.price).toLocaleString("en-US") + " " + currency, x + cardWidth / 2, y + 341);
    if (isOwned) {
      ctx.fillStyle = "#c5e8ca";
      ctx.font = "600 18px sans-serif";
      ctx.fillText("OWNED", x + cardWidth / 2, y + 382);
    }
  }
  ctx.fillStyle = "#d4e4d7";
  ctx.font = "600 20px sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("PAGE " + (page + 1) + " OF " + pageCount, width - 28, height - 14);
  return canvas.toBuffer("image/png");
}
export async function renderShop(prisma, guildId, userId, page = 0, category = "all") {
  const [purchases, account] = await Promise.all([
    getCurrencyPurchases(prisma, guildId, userId),
    getCurrencyAccount(prisma, guildId, userId)
  ]);
  const activeCategory = SHOP_CATEGORIES.some((entry) => entry.id === category) ? category : "all";
  const featuredItems = getWeeklyFeaturedItems();
  const visibleShopItems = SHOP_ITEMS.filter((item) => !item.hidden);
  const filteredItems = activeCategory === "all" ? visibleShopItems :
    activeCategory === "featured" ? featuredItems.filter((item) => !item.hidden) :
    visibleShopItems.filter((item) =>
      activeCategory === "coins" ? item.currency === "coins" :
      activeCategory === "gems" ? item.currency === "gems" : item.category === activeCategory
    );
  const owned = new Set(purchases.map((purchase) => purchase.itemId));
  const pageSize = 6;
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const currentPage = Math.min(Math.max(Number.isInteger(page) ? page : 0, 0), pageCount - 1);
  const pageItems = filteredItems.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const grid = await renderShopGridImage(pageItems, owned, currentPage, pageCount);
  const files = [new AttachmentBuilder(grid, { name: "avero-shop-grid.png" })];
  const balance = (account?.balance ?? 0).toLocaleString("en-US");
  const gems = (account?.gemBalance ?? 0).toLocaleString("en-US");
  const categoryName = SHOP_CATEGORIES.find((entry) => entry.id === activeCategory)?.label ?? "All items";
  const container = new ContainerBuilder().setAccentColor(THEME.colors.primary);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    subtext("AVERO / SHOP") + "\n" + heading("Avero Shop", 2) + "\n\n" +
    getAssetSymbol("coin") + " **" + balance + " coins**  ·  ◆ **" + gems + " gems**\n" +
    "**" + categoryName + "** · " + filteredItems.length + " items\n" +
    "-# Weekly picks rotate every week · virtual collectibles only"
  ));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL("attachment://avero-shop-grid.png").setDescription("Avero shop item grid, page " + (currentPage + 1))
  ));
  const categoryMenu = new StringSelectMenuBuilder()
    .setCustomId(componentId(userId, "shop_category"))
    .setPlaceholder("Browse shop categories")
    .addOptions(SHOP_CATEGORIES.map((entry) => ({
      label: entry.label, value: entry.id, description: entry.description, default: entry.id === activeCategory
    })));
  container.addActionRowComponents(new ActionRowBuilder().addComponents(categoryMenu));
  for (let index = 0; index < pageItems.length; index += 5) {
    const row = new ActionRowBuilder().addComponents(pageItems.slice(index, index + 5).map((item) =>
      new ButtonBuilder()
        .setCustomId(componentId(userId, "item", item.id + ":" + currentPage + ":shop"))
        .setLabel(item.name.length > 18 ? item.name.slice(0, 16) + "…" : item.name)
        .setStyle(ButtonStyle.Secondary)
    ));
    container.addActionRowComponents(row);
  }
  if (pageCount > 1) {
    container.addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(componentId(userId, "shop_page", activeCategory + ":" + Math.max(0, currentPage - 1))).setLabel("Previous").setStyle(ButtonStyle.Secondary).setDisabled(currentPage === 0),
      new ButtonBuilder().setCustomId(componentId(userId, "shop_page", activeCategory + ":" + Math.min(pageCount - 1, currentPage + 1))).setLabel("Next").setStyle(ButtonStyle.Primary).setDisabled(currentPage === pageCount - 1)
    ));
  }
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(subtext("PAGE " + (currentPage + 1) + " OF " + pageCount + " · SELECT AN ITEM TO VIEW DETAILS")));
  validateGamePanelPayload({ components: [container.toJSON()] });
  return { flags: MessageFlags.IsComponentsV2, components: [container], files };
}
export async function renderWorkJobsPage(userId, page = 0) {
  const pageSize = 5;
  const pageCount = Math.max(1, Math.ceil(WORK_JOBS.length / pageSize));
  const currentPage = Math.min(Math.max(Number.isInteger(page) ? page : 0, 0), pageCount - 1);
  const jobs = WORK_JOBS.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const professor = await professorArtwork(72);
  const sections = jobs.map((job, index) =>
    "**" + (currentPage * pageSize + index + 1) + ". " + job.name + "** · " + job.salary.toLocaleString("en-US") + " coins/shift\n" + job.description + "\n-# Unlock requirement: " + (job.requiredShifts === 0 ? "Available immediately" : job.requiredShifts + " lifetime shifts")
  );
  sections.push("**Professor’s tip** · Apply with `/work apply`, then complete a shift. The Repair Kit and Pocket Hourglass improve your routine.");
  const buttons = pageCount > 1 ? [
    { ...button(userId, "work_page", "‹ Previous", String(Math.max(0, currentPage - 1))), disabled: currentPage === 0 },
    { ...button(userId, "work_page", "Next ›", String(Math.min(pageCount - 1, currentPage + 1))), disabled: currentPage === pageCount - 1 }
  ] : [];
  return gamePayload(createGamePanel({
    title: flaticonEmoji("tools", "🧰") + " Available careers", eyebrow: "AVERO WORK · CAREER BOARD",
    description: "Browse five roles at a time. Apply with `/work apply` and select a career.",
    sections, sectionThumbnails: [null, null, null, null, null, professor.filename],
    buttons, footer: "PAGE " + (currentPage + 1) + " OF " + pageCount + " · " + WORK_JOBS.length + " CAREERS"
  }), [professor.file]);
}
export async function renderInventory(prisma, guildId, userId, page = 0) {
  const purchases = await getCurrencyPurchases(prisma, guildId, userId);
  const itemMap = new Map(SHOP_ITEMS.map((item) => [item.id, item]));
  const items = purchases.map((purchase) => itemMap.get(purchase.itemId)).filter((item) => item && !item.hidden);
  const pageSize = 5;
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(Math.max(Number.isInteger(page) ? page : 0, 0), pageCount - 1);
  const pageItems = items.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const marketValue = (entries) => entries.reduce((total, item) => {
    const currency = item.currency === "gems" ? "gems" : "coins";
    total[currency] += item.price;
    return total;
  }, { coins: 0, gems: 0 });
  const totalMarketValue = marketValue(items);
  const pageMarketValue = marketValue(pageItems);
  const collection = pageItems.length
    ? pageItems.map((item) => collectibleIcon(item) + " **" + item.name + "** · " + item.rarity)
    : ["No collectibles yet. Browse the shop to get your first one."];
  const visibleCatalogCount = SHOP_ITEMS.filter((item) => !item.hidden).length;
  const progress = Math.round((items.length / Math.max(1, visibleCatalogCount)) * 100);
  const completedSets = buildCollectionSetProgress(items.map((item) => item.id)).filter((set) => set.complete).length;
  const pageButtons = [
    { ...button(userId, "collection_first", "≪", "0"), disabled: currentPage === 0 },
    { ...button(userId, "collection_prev", "‹", String(Math.max(0, currentPage - 1)), ButtonStyle.Secondary, flaticonEmoji("chevrons-left", "‹")), disabled: currentPage === 0 },
    button(userId, "inventory", "↻", String(currentPage), ButtonStyle.Secondary, flaticonEmoji("refresh", "↻")),
    { ...button(userId, "collection_next", "›", String(Math.min(pageCount - 1, currentPage + 1)), ButtonStyle.Secondary, flaticonEmoji("chevrons-right", "›")), disabled: currentPage === pageCount - 1 },
    { ...button(userId, "collection_last", "≫", String(pageCount - 1)), disabled: currentPage === pageCount - 1 }
  ];
  return gamePayload(createGamePanel({
    title: flaticonEmoji("folder", "🎒") + " Your inventory",
    eyebrow: "COLLECTION",
    description: "**Total Market Value:** " + totalMarketValue.coins.toLocaleString("en-US") + " coins · " + totalMarketValue.gems.toLocaleString("en-US") + " gems\n**Page Market Value:** " + pageMarketValue.coins.toLocaleString("en-US") + " coins · " + pageMarketValue.gems.toLocaleString("en-US") + " gems\n**Collection progress:** " + items.length + "/" + visibleCatalogCount + " · " + progress + "%\n**Sets completed:** " + completedSets + "/3",
    sections: collection,
    sectionButtons: [
      ...pageItems.map((item) => button(userId, "item", "Details", item.id + ":" + currentPage + ":inventory", ButtonStyle.Secondary, collectibleButtonEmoji(item.id)))
    ],
    color: items.length === SHOP_ITEMS.length ? THEME.colors.success : THEME.colors.primary,
    buttons: [...pageButtons, button(userId, "collections", "Set atlas", "", ButtonStyle.Secondary, uiEmoji("collections", "🗺️")), button(userId, "shop", "Shop", "", ButtonStyle.Secondary, uiEmoji("shop", "🛍️"))],
    footer: "PAGE " + (currentPage + 1) + " OF " + pageCount,
    separators: "before-sections"
  }));
}
export async function renderCollectionSets(prisma, guildId, userId, controlUserId = userId, page = 0) {
  const [purchases, stats, account] = await Promise.all([
    getCurrencyPurchases(prisma, guildId, userId),
    prisma.currencyTransaction?.groupBy ? getCurrencyStats(prisma, guildId, userId) : {},
    prisma.currencyAccount?.findUnique ? getCurrencyAccount(prisma, guildId, userId) : null
  ]);
  const ownedItemIds = purchases.map((purchase) => purchase.itemId);
  const sets = buildCollectionSetProgress(ownedItemIds);
  const completedSets = sets.filter((set) => set.complete);
  const visibleOwnedCount = new Set(ownedItemIds.filter((id) => SHOP_ITEMS.some((item) => item.id === id && !item.hidden))).size;
  const badgeMetrics = {
    ...stats,
    dailyStreak: account?.dailyStreak ?? 0,
    ownedCount: visibleOwnedCount,
    completedSets: completedSets.length
  };
  await syncAchievementBadges(prisma, userId, badgeMetrics);
  const memberTitles = prisma.memberTitle?.findMany ? await getMemberTitles(prisma, guildId, userId) : [];
  const unlockedBadgeIds = new Set(memberTitles.filter((entry) => entry.source === "achievement_badge").map((entry) => entry.titleId));
  const unlockedBadges = ACHIEVEMENT_BADGES.filter((badge) => unlockedBadgeIds.has(badge.id));
  const completed = completedSets.length;
  await Promise.all(completedSets.map((set) => {
    const title = TITLE_CATALOG.find((entry) => entry.name === set.title);
    return title ? unlockMemberTitle(prisma, guildId, userId, title.id, "milestone") : null;
  }));
  if (completed === sets.length) {
    const allSetsTitle = TITLE_CATALOG.find((entry) => entry.id === "shelf_lord");
    if (allSetsTitle) await unlockMemberTitle(prisma, guildId, userId, allSetsTitle.id, "milestone");
  }
  const pageSize = 7;
  const pageCount = Math.max(1, Math.ceil(sets.length / pageSize));
  const currentPage = Math.min(Math.max(Number.isInteger(page) ? page : 0, 0), pageCount - 1);
  const pageSets = sets.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const badgeSection = "**Achievement badges · " + unlockedBadges.length + "/" + ACHIEVEMENT_BADGES.length + "**\n" +
    (unlockedBadges.length ? unlockedBadges.map((badge) => badge.emoji + " " + badge.name).join("  ") : "Complete milestones in /achievements to unlock your first badge.") +
    "\n-# Select up to five badges in /profile to display beside your name.";
  const sections = [badgeSection, ...pageSets.map((set) =>
    (set.complete ? "✓ " : "◇ ") + set.icon + " **" + set.name + "** · " + set.ownedCount + "/" + set.totalCount + "\n" +
    set.items.map((item) => (item.owned ? "✓ " : "◇ ") + item.name).join(" · ") + "\n" +
    "**Title:** " + set.title + (set.complete ? " · Unlocked" : " · " + set.progress + "%")
  )];
  return gamePayload(createGamePanel({
    title: flaticonEmoji("grid", "🗺️") + " The Collection Atlas",
    eyebrow: "AVERO • COLLECTION ATLAS",
    description: "**" + completed + " / " + sets.length + " themed sets completed**\nAchievement badges and collectible sets live together here. Complete milestones in /achievements and showcase up to five on /profile.",
    sections,
    color: completed === sets.length ? THEME.colors.success : THEME.colors.primary,
    buttons: [
      ...(pageCount > 1 ? [
        { ...button(controlUserId, "collections_page", "← Previous", String(Math.max(0, currentPage - 1))), disabled: currentPage === 0 },
        { ...button(controlUserId, "collections_page", "Next →", String(Math.min(pageCount - 1, currentPage + 1))), disabled: currentPage === pageCount - 1 }
      ] : []),
      button(controlUserId, "inventory", "My collection", "", ButtonStyle.Secondary, uiEmoji("inventory", "🎒")),
      button(controlUserId, "shop", "Browse shop", "", ButtonStyle.Primary, uiEmoji("shop", "🛍️")),
      button(controlUserId, "balance", "Wallet", "", ButtonStyle.Secondary, getAssetSymbol("coin"))
    ],
    footer: "COLLECTION ATLAS • GLOBAL PROGRESS",
  }));
}
export async function renderItemDetails(prisma, guildId, userId, itemId, page = 0, source = "inventory", selectedColor = null) {
  const item = SHOP_ITEMS.find((candidate) => candidate.id === itemId);
  if (!item || item.hidden) return gamePayload(createGamePanel({
    title: flaticonEmoji("archive", "📦") + " Legacy collectible archived",
    description: item?.hidden ? "This retired badge is no longer available in the shop. Historical purchase records are preserved." : "That item is no longer in the Avero catalog.",
    eyebrow: "COLLECTION",
    buttons: [button(userId, source === "shop" ? "shop" : "inventory", source === "shop" ? "Back to shop" : "Back to collection", source === "shop" ? "" : String(page), ButtonStyle.Primary)]
  }));
  const [purchases, account, profile] = await Promise.all([
    getCurrencyPurchases(prisma, guildId, userId),
    getCurrencyAccount(prisma, guildId, userId),
    getMemberProfile(prisma, guildId, userId)
  ]);
  const owned = purchases.some((purchase) => purchase.itemId === item.id);
  const colorOptions = [
    { label: "Violet", value: String(0x8b7cff), description: "Avero signature purple" },
    { label: "Mint", value: String(0x42d6c5), description: "Fresh teal" },
    { label: "Sky", value: String(0x65a9ff), description: "Bright blue" },
    { label: "Coral", value: String(0xff9b70), description: "Warm coral" },
    { label: "Rose", value: String(0xf078a8), description: "Soft pink" },
    { label: "Gold", value: String(0xe5c45d), description: "Warm gold" },
    { label: "Silver", value: String(0x9ba5b4), description: "Cool silver" },
    { label: "White", value: String(0xffffff), description: "Clean white" }
  ];
  const activeColor = Number.isInteger(selectedColor) && PROFILE_ACCENTS.includes(selectedColor)
    ? selectedColor : (profile?.profileAccentColor ?? PROFILE_ACCENTS[0]);
  const equipped = owned && (Array.isArray(profile?.profileShowcaseBadgeIds) && profile.profileShowcaseBadgeIds.length
    ? profile.profileShowcaseBadgeIds.includes(item.id)
    : profile?.equippedBadgeItemId === item.id);
  const frameEquipped = owned && profile?.equippedFrameItemId === item.id;
  const avatarDecorationEquipped = owned && profile?.equippedAvatarDecorationId === item.id;
  let previewFile = null;
  if (item.category === "cosmetics" || item.category === "badges") {
    try {
      const isCosmetic = item.category === "cosmetics";
      const isAnimated = isCosmetic && item.animated !== false;
      const previewOptions = {
        username: "Avero Preview", renderScale: 0.35, previewFrames: 4,
        title: item.name, accentColor: activeColor,
        frame: isCosmetic && !AVATAR_DECORATION_IDS.has(item.id) ? item.id : null,
        avatarDecoration: isCosmetic && AVATAR_DECORATION_IDS.has(item.id) ? item.id : null,
        badges: item.category === "badges" ? [{ name: item.name, png: await renderRegisteredAsset(getCollectibleAssetId(item.id), 64) }] : [],
        showBadges: false,
        coins: 1200, collectionCount: 8, gamesPlayed: 24, dailyStreak: 3
      };
      const previewBuffer = isCosmetic
        ? (isAnimated ? await renderAnimatedProfileCard(previewOptions) : await renderProfileCard(previewOptions))
        : await renderProfileCard(previewOptions);
      previewFile = new AttachmentBuilder(previewBuffer, { name: isAnimated ? "avero-item-preview.gif" : "avero-item-preview.png" });
    } catch { previewFile = null; }
  }
  const cosmeticColorMenu = item.category === "cosmetics" && !owned
    ? new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
      .setCustomId(componentId(userId, "shop_color", item.id + ":" + String(activeColor)))
      .setPlaceholder("Pick a colour for this cosmetic")
      .addOptions(colorOptions.map((option) => ({ ...option, default: Number(option.value) === activeColor }))))
    : null;
  const panel = createGamePanel({
    title: flaticonEmoji("document", "📄") + " " + collectibleIcon(item) + " " + item.name,
    eyebrow: "ITEM DETAILS",
    sections: previewFile ? ["**Live preview**\n" + (item.category === "cosmetics" && !owned ? "Choose a colour below to preview the finish before you buy." : "Here is how it looks on a profile card.")] : [],
    sectionThumbnails: previewFile ? [item.category === "cosmetics" && item.animated !== false ? "avero-item-preview.gif" : "avero-item-preview.png"] : [],
    description: "### " + item.rarity + " COLLECTIBLE\n" + item.description + "\n\n" +
      (owned ? "✓ **In your collection**" : "◇ **Not collected yet**") + (equipped ? "\n✦ **Equipped badge**" : "") + (frameEquipped ? "\n▧ **Equipped profile frame**" : "") + (avatarDecorationEquipped ? "\n✧ **Equipped avatar decoration**" : "") +
      "\n" + flaticonEmoji("payment", "◈") + " Catalog price: **" + item.price.toLocaleString("en-US") + " " + (item.currency === "gems" ? "gems" : "coins") + "**" +
      "\nYour balance: **" + (item.currency === "gems" ? (account?.gemBalance ?? 0) : (account?.balance ?? 0)).toLocaleString("en-US") + " " + (item.currency === "gems" ? "gems" : "coins") + "**",
    selectMenus: cosmeticColorMenu ? [cosmeticColorMenu] : [],
    footer: "COLLECTIBLE CODE • " + item.id.toUpperCase(),
    color: owned ? THEME.colors.success : THEME.colors.primary,
    buttons: [
      button(userId, source === "shop" ? "shop" : "inventory", source === "shop" ? "Back to shop" : "Back to collection", source === "shop" ? "" : String(page), ButtonStyle.Secondary, source === "shop" ? uiEmoji("shop", "🛍️") : uiEmoji("inventory", "🎒")),
      ...(owned && item.category === "badges" ? [equipped ? button(userId, "unequip_badge", "Unequip badge", item.id, ButtonStyle.Secondary) : button(userId, "equip_badge", "Equip badge", item.id, ButtonStyle.Success)] :
        owned && AVATAR_DECORATION_IDS.has(item.id) ? [avatarDecorationEquipped ? button(userId, "unequip_avatar_decoration", "Remove avatar deco", item.id, ButtonStyle.Secondary) : button(userId, "equip_avatar_decoration", "Equip avatar deco", item.id, ButtonStyle.Success)] :
        owned && item.category === "cosmetics" ? [frameEquipped ? button(userId, "unequip_frame", "Remove frame", item.id, ButtonStyle.Secondary) : button(userId, "equip_frame", "Use as frame", item.id, ButtonStyle.Success)] :
        owned ? [] : [button(userId, "buy", "Confirm · " + item.price, item.id + ":" + String(activeColor), ButtonStyle.Primary)]),
      ...(source === "shop" ? [] : [button(userId, "shop", "Browse shop", "", ButtonStyle.Secondary, uiEmoji("shop", "🛍️"))])
    ]
  });
  if (item.category === "cosmetics") {
    const accentPresets = [
      { label: "Aurora · violet / cyan", value: String(0x8b7cff) },
      { label: "Glacier · ice / blue", value: String(0x65a9ff) },
      { label: "Ember · coral / gold", value: String(0xff9b70) },
      { label: "Orchid · pink / purple", value: String(0xf078a8) },
      { label: "Verdant · mint / jade", value: String(0x42d6c5) },
      { label: "Solar · amber / yellow", value: String(0xe5c45d) }
    ];
    panel.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId("avero|" + userId + "|cosmetic_accent_select|" + item.id + ":" + source)
        .setPlaceholder("Choose an accent gradient for your profile decor")
        .addOptions(accentPresets.map((preset) => ({
          label: preset.label,
          value: preset.value,
          default: Number(preset.value) === (profile?.profileAccentColor ?? PROFILE_ACCENTS[0])
        })))
    ));
  }
  return gamePayload(panel, previewFile ? [previewFile] : []);
}
export function renderScavenge(result, userId, route, item) {
  if (!result.claimed) {
    const next = new Date(result.account.lastScavengeAt.getTime() + SCAVENGE_COOLDOWN_MS);
    return gamePayload(createGamePanel({
      title: "You're on cooldown.",
      description: flaticonEmoji("hourglass", uiEmoji("cooldown", "⏳")) + " You've explored recently. Your next run opens <t:" + Math.floor(next.getTime() / 1000) + ":R>.",
      eyebrow: "SCAVENGE",
      color: THEME.colors.warning,
      footer: flaticonEmoji("stopwatch", uiEmoji("timer", "⏱️")) + " ONE EXPEDITION EVERY 20 MINUTES",
      buttons: navButtons(userId, true)
    }));
  }
  const dropText = result.itemId && item
    ? "\n\n" + flaticonEmoji("sparkle-burst", uiEmoji("reward-sparkle", "🎁")) + " **New collectible**\n" + collectibleButtonEmoji(item.id) + " **" + item.name + "** · " + item.rarity + "\nAdded to your collection."
    : result.duplicateItemId && item
      ? "\n\n" + uiEmoji("reward-sparkle", "🔁") + " **Duplicate find** · " + collectibleButtonEmoji(item.id) + " **" + item.name + "**\nConverted to **+" + result.bonus + " coins**."
      : "";
  return gamePayload(createGamePanel({
    title: result.itemId ? "New find!" : "Run complete.",
    description: "### " + flaticonEmoji("wind", uiEmoji("scavenge", "🧭")) + " " + route.name + "\n" + route.description + "\n\n" + uiEmoji(result.itemId || result.amount > 0 ? "win" : "reward-sparkle", "✦") + " **+" + result.amount + " coins**" + dropText +
      "\n\nWallet: **" + result.account.balance.toLocaleString("en-US") + " coins**\nNext run in 20 minutes.",
    eyebrow: "SCAVENGE",
    color: result.itemId ? THEME.colors.success : THEME.colors.primary,
    footer: uiEmoji("success", "✓") + " REWARDS SAVED • FREE TO PLAY",
    buttons: [button(userId, "scavenge", "Run it back", route.id, ButtonStyle.Primary, uiEmoji("scavenge", "🧭")), ...navButtons(userId, true).slice(0, 4)]
  }));
}
export async function runScavenge(prisma, guildId, userId, routeId = null, now = new Date()) {
  const route = routeId
    ? SCAVENGE_ROUTES.find((candidate) => candidate.id === routeId)
    : SCAVENGE_ROUTES[randomInt(SCAVENGE_ROUTES.length)];
  if (!route) throw new RangeError("Choose a valid scavenge route.");
  const amount = randomInt(SCAVENGE_REWARD_MIN, SCAVENGE_REWARD_MAX + 1);
  const purchases = await getCurrencyPurchases(prisma, guildId, userId);
  const ownedTools = new Set(purchases.map((purchase) => purchase.itemId));
  const dropChance = getScavengeDropChance(ownedTools);
  const searchPool = buildScavengeSearchPool(route, ownedTools);
  const drop = randomInt(100) < dropChance;
  let itemId = null;
  if (drop) {
    const totalWeight = searchPool.reduce((sum, candidate) => sum + candidate.weight, 0);
    let ticket = randomInt(totalWeight);
    for (const candidate of searchPool) {
      ticket -= candidate.weight;
      if (ticket < 0) { itemId = candidate.id; break; }
    }
  }
  const result = await claimScavengeReward(prisma, guildId, userId, {
    amount,
    cooldownMs: SCAVENGE_COOLDOWN_MS,
    itemId,
    now
  });
  return renderScavenge(result, userId, route, itemId ? SHOP_ITEMS.find((candidate) => candidate.id === itemId) : null);
}
export function renderWork(result, userId) {
  if (!result.worked) {
    const description = result.reason === "not_employed"
      ? "Choose a career with **/work list**, apply, then return here for your next shift."
      : "Your next shift opens " + (result.nextAt ? "<t:" + Math.floor(result.nextAt.getTime() / 1000) + ":R>." : "soon.");
    return gamePayload(createGamePanel({
      title: result.reason === "not_employed" ? "Choose a career first." : "You're off the clock.",
      description, eyebrow: "WORKSHOP", color: THEME.colors.warning,
      footer: uiEmoji("timer", "⏱️") + " CAREER SHIFT • " + (result.cooldownMs === 55 * 60 * 1000 ? "55" : "60") + " MINUTE COOLDOWN", buttons: navButtons(userId, true)
    }));
  }
  return gamePayload(createGamePanel({
    title: "Shift done.",
    description: "### " + flaticonEmoji("tools", uiEmoji("work", "🧰")) + " " + result.job.name + "\n\n" + uiEmoji("win") + " **+" + result.salary.toLocaleString("en-US") + " coins**\nWallet: **" + result.account.balance.toLocaleString("en-US") + " coins**\n" + result.current.shifts + " shifts completed · " + result.current.promotions + "/3 promotions" + (result.promoted ? "\n\n" + flaticonEmoji("rocket", "★") + " Promotion earned!" : "") + "\n\nBack in " + (result.cooldownMs === 55 * 60 * 1000 ? "55" : "60") + " minutes.",
    eyebrow: "WORKSHOP", color: THEME.colors.success,
    footer: "CAREER SHIFT • REWARD ADDED TO YOUR GLOBAL WALLET", buttons: navButtons(userId, true)
  }));
}
export function renderPromotionAnnouncement(result, userId) {
  if (!result?.promoted) return null;
  const rank = ["", "Level I", "Level II", "Level III"][result.promotion] ?? "New level";
  const comments = {
    1: "Manager's note: Great start. Your consistency is already making a difference.",
    2: "Manager's note: Excellent progress. You have earned the team's trust.",
    3: "Manager's note: Outstanding work. You are now at the top rank."
  };
  return {
    content: flaticonEmoji("trophy", "🏆") + " **Promotion unlocked!**\n<@" + userId + "> congratulations on reaching **" + rank + "** as **" + result.job.name + "**!\n\n-# " + (comments[result.promotion] ?? "Manager's note: Well earned. Keep up the great work.") + "\n\n**PROMOTION AWARDED**",
    allowedMentions: { users: [userId] }
  };
}
export async function runWork(prisma, guildId, userId) {
  const purchases = await getCurrencyPurchases(prisma, guildId, userId);
  const ownedTools = new Set(purchases.map((purchase) => purchase.itemId));
  const result = await runJobShift(prisma, guildId, userId, {
    cooldownMs: ownedTools.has("hourglass") ? 55 * 60 * 1000 : undefined,
    bonusCoins: ownedTools.has("repair_kit") ? 5 : 0
  });
  const payload = renderWork(result, userId);
  const promotionAnnouncement = renderPromotionAnnouncement(result, userId);
  return promotionAnnouncement ? { ...payload, promotionAnnouncement } : payload;
}
export function renderDaily(result, userId, { reward = DAILY_REWARD, perk = null } = {}) {
  const perkLabel = perk?.flair ?? (perk?.label ? perk.label + " role" : "Role");
  const perkLine = perk?.dailyBonus
    ? "\n\n" + perkLabel + " bonus: **+" + perk.dailyBonus + " coins**."
    : "";
  if (!result.claimed) {
    const nextClaim = new Date(result.account.lastDailyAt.getTime() + DAILY_COOLDOWN_MS);
    return gamePayload(createGamePanel({
      title: "Already claimed.",
      description: "Today's **+" + reward + " coins** are already in your wallet." +
        "\n" + flaticonEmoji("flame", "🔥") + " Streak: **" + (result.account.dailyStreak ?? 0) + " days**." + perkLine +
        "\n\nNext drop <t:" + Math.floor(nextClaim.getTime() / 1000) + ":R>.",
      eyebrow: "DAILY DROP", color: THEME.colors.warning,
      footer: uiEmoji("timer", "⏱️") + " ONE CLAIM EVERY 24 HOURS", buttons: navButtons(userId)
    }));
  }
  return gamePayload(createGamePanel({
    title: flaticonEmoji("calendar", "✨") + " Daily claimed.",
    description: "## " + uiEmoji("win", "✨") + " +" + (result.amount ?? reward) + " coins" + (result.streakBonus ? " · +" + result.streakBonus + " streak bonus" : "") + "\nWallet: **" + result.account.balance.toLocaleString("en-US") + " coins**" +
      "\n" + flaticonEmoji("flame", "🔥") + " Streak: **" + (result.dailyStreak ?? result.account.dailyStreak ?? 1) + " days**." +
      (result.streakGems ? "\n" + uiEmoji("gem-currency", "◆") + " **+" + result.streakGems + " gem** · 7-day streak reward." : "") +
      (result.roleBonusGems ? "\n" + uiEmoji("gem-currency", "◆") + " **+" + result.roleBonusGems + " bonus gems** · role reward." : "") + perkLine +
      "\n\nSee you tomorrow.",
    eyebrow: "DAILY DROP", color: THEME.colors.success,
    footer: uiEmoji("success", "✓") + " REWARD ADDED TO YOUR GLOBAL WALLET", buttons: navButtons(userId)
  }));
}
export function renderGuess(guess, answer, result, userId, rewardsEnabled = true) {
  const won = guess === answer;
  const rewarded = won && result?.awarded === true;
  const nextReward = result?.account?.lastGameRewardAt
    ? new Date(result.account.lastGameRewardAt.getTime() + GUESS_REWARD_COOLDOWN_MS)
    : null;
  const outcome = rewarded
    ? uiEmoji("win", "✦") + " **+" + GUESS_REWARD + " coins**\nBalance: **" + result.account.balance.toLocaleString("en-US") + "**."
    : won
      ? (rewardsEnabled ? "Correct guess! Your coin reward is still cooling down." : "Correct guess! Currency rewards are paused in this server.") +
        (nextReward ? "\nNext reward: <t:" + Math.floor(nextReward.getTime() / 1000) + ":R>" : "")
      : "No coins lost. Try again.";
  return gamePayload(createGamePanel({
    title: rewarded ? "Perfect guess!" : won ? "Correct guess!" : uiEmoji("error", "⚠️") + " Not this time",
    description: "### " + flaticonEmoji("target", uiEmoji("guess", "🎯")) + " Your pick: **" + guess + "** · Answer: **" + answer + "**\n\n" +
      outcome + "\n\n**Play again**",
    eyebrow: "GUESS",
    color: rewarded ? THEME.colors.success : won ? THEME.colors.warning : THEME.colors.primary,
    footer: "NUMBER GAME • NO WAGERS • ONE COIN REWARD EVERY 10 MINUTES",
    buttons: [1, 2, 3, 4, 5].map((number) => button(userId, "guess", String(number), String(number), number === guess ? ButtonStyle.Primary : ButtonStyle.Secondary))
      .concat(navButtons(userId).slice(0, 2))
  }));
}
export function renderVaultChallenge(challenge, userId, { hasNotebook = false, rewardsEnabled = true } = {}) {
  return gamePayload(createGamePanel({
    title: flaticonEmoji("hourglass", "🔐") + " Today's vault is ready",
    eyebrow: "THE VAULT • " + challenge.date,
    description: "### " + flaticonEmoji("key", uiEmoji("vault", "🔐")) + " Daily three-dial puzzle\n" + challenge.clues.join("\n") +
      (hasNotebook ? "\n\n**Field Notebook hint:** the three digits add up to **" + challenge.code.split("").reduce((sum, digit) => sum + Number(digit), 0) + "**." : "") +
      "\n\nSubmit your three-digit solution with `/vault code:000`.\n-# One code submission per member per UTC day. " +
      (rewardsEnabled ? "A correct solve earns 25 coins. " : "Currency rewards are paused in this server. ") +
      "Free play · No wagers.",
    footer: "THE VAULT • SERVER DAILY PUZZLE • FREE PLAY",
    buttons: navButtons(userId, true).slice(0, 4)
  }));
}
export function renderVault({ guess, challenge, won, reward, rewardsEnabled = true, userId }) {
  const rewarded = won && reward?.awarded === true;
  const nextReward = reward?.account?.lastGameRewardAt
    ? new Date(reward.account.lastGameRewardAt.getTime() + GUESS_REWARD_COOLDOWN_MS)
    : null;
  const outcome = rewarded
    ? "\n\n" + uiEmoji("win", "✦") + " **+" + GUESS_REWARD + " coins** · Balance: **" + reward.account.balance.toLocaleString("en-US") + "**."
    : won && !rewardsEnabled
      ? "\n\nVault solved! Currency rewards are paused in this server, so no coins were added."
      : won && reward?.reason === "already_claimed"
        ? "\n\nYour Vault reward has already been claimed for today."
        : won && reward?.reason === "cooldown"
          ? "\n\nYour game reward cooldown is active. Try again after it expires."
          : won
            ? "\n\nVault solved! " + (nextReward ? "\nNext reward: <t:" + Math.floor(nextReward.getTime() / 1000) + ":R>" : "")
        : "\n\nNo coins lost. Your next Vault attempt is available at 00:00 UTC.";
  return gamePayload(createGamePanel({
    title: won ? flaticonEmoji("verified-badge", "🔓") + " Vault unlocked" : uiEmoji("error", "🔒") + " Vault stays locked",
    eyebrow: "THE VAULT • " + challenge.date,
    description: "### " + uiEmoji("vault", "🔐") + " Daily three-dial puzzle\n" + challenge.clues.join("\n") +
      "\n\nYour code: **" + guess + "** · " + (won ? "Correct" : "Not quite") +
      (won ? "\nToday's code: **" + challenge.code + "**" : "") + outcome +
      "\n\n-# One submission per member per UTC day. No entry fee or wager; game wins award coins.",
    color: rewarded ? THEME.colors.success : won ? THEME.colors.primary : THEME.colors.warning,
    footer: "THE VAULT • SERVER DAILY PUZZLE • FREE PLAY",
    buttons: navButtons(userId, true).slice(0, 4)
  }));
}
export function renderCoinflip(call, result, reward, userId, rewardsEnabled = true) {
  const won = call === result;
  const outcome = won
    ? reward?.awarded
      ? uiEmoji("win", "🎉") + " **You won · +" + reward.amount + " coins**\nBalance: **" + reward.account.balance.toLocaleString("en-US") + " coins**"
      : uiEmoji("win", "🎉") + " **You won!**\n" + (rewardsEnabled ? "" : "Currency rewards are paused in this server, so no coins were added.")
    : "Not this time — no coins were lost. Try again whenever you like.";
  return gamePayload(createGamePanel({
    title: won ? "A clean call!" : "The coin landed",
    eyebrow: "COINFLIP",
    description: flaticonEmoji("coin-hand", "🪙") + " Free play · no wagers · virtual coins only\n\nYou called **" + call.toUpperCase() + "**\nAvero flipped **" + result.toUpperCase() + "**\n\n" + outcome,
    footer: flaticonEmoji("money-cycle", "↻") + " FREE PLAY • NO WAGERS • VIRTUAL COINS ONLY",
    buttons: [
      button(userId, "coinflip", "Heads", "heads", ButtonStyle.Primary, getAssetSymbol("coin")),
      button(userId, "coinflip", "Tails", "tails", ButtonStyle.Secondary, getAssetSymbol("coin")),
      ...navButtons(userId, true).slice(0, 2)
    ]
  }));
}
export function renderRps(playerChoice, botChoice, userId, reward = null, rewardsEnabled = true) {
  const tie = playerChoice === botChoice;
  const won = !tie && BEATS[playerChoice] === botChoice;
  const rewardText = reward?.awarded
    ? "\n\n✦ **+" + GUESS_REWARD + " coins** · Balance: **" + reward.account.balance.toLocaleString("en-US") + "**."
    : won
      ? "\n\n" + (rewardsEnabled ? "" : "You won, but currency rewards are paused in this server. No coins were added.")
      : "\n\nNo coins were lost. No wagers.";
  const outcome = (tie ? "It's a tie!" : won ? uiEmoji("win", "✦") + " **You win this round!**" : "**Avero wins this round.**") + rewardText;
  const symbols = { rock: "✊", paper: "✋", scissors: "✌️" };
  return gamePayload(createGamePanel({
    title: flaticonEmoji("grid", "✊") + " Duel deck — rock, paper, scissors",
    description: "### " + symbols[playerChoice] + " You: " + LABELS[playerChoice] + "\n### " + symbols[botChoice] + " Avero: " + LABELS[botChoice] +
      "\n\n" + outcome + "\n\n**Play another round** · Free · No wagers",
    eyebrow: "DUEL DECK",
    color: tie ? THEME.colors.primary : won ? THEME.colors.success : THEME.colors.warning,
    footer: "DUEL DECK • FREE PLAY • NO WAGERS",
    buttons: CHOICES.map((choice) => button(userId, "rps", LABELS[choice], choice, choice === playerChoice ? ButtonStyle.Primary : ButtonStyle.Secondary))
      .concat(navButtons(userId).slice(0, 1))
  }));
}
export function renderBuy(result, item, userId) {
  const currency = item.currency === "gems" ? "gems" : "coins";
  const balance = currency === "gems" ? (result.account?.gemBalance ?? 0) : (result.account?.balance ?? 0);
  const success = result.purchased;
  const title = success ? uiEmoji("unlock", "🔓") + " Item unlocked!" : result.reason === "owned" ? "Already in your collection" : uiEmoji("warning", "⚠️") + " Not enough " + currency;
  const description = success
    ? "### " + collectibleIcon(item) + " " + item.name + "\nUnlocked for **" + item.price + " " + currency + "**.\n\nBalance: **" + balance.toLocaleString("en-US") + " " + currency + "**."
    : result.reason === "owned" ? "You already own **" + item.name + "**. Your balance was not charged again."
      : "**" + item.name + "** costs **" + item.price + " " + currency + "**.\nBalance: **" + balance.toLocaleString("en-US") + " " + currency + "**.";
  return gamePayload(createGamePanel({
    title, description, eyebrow: "SHOP", color: success ? THEME.colors.success : THEME.colors.warning, footer: "SHOP • VIRTUAL COLLECTIBLES",
    buttons: [button(userId, "shop", "Back to shop", "", ButtonStyle.Primary, uiEmoji("shop", "🛍️")), button(userId, "inventory", "My collection", "", ButtonStyle.Secondary, uiEmoji("inventory", "🎒")), button(userId, "balance", "Wallet", "", ButtonStyle.Secondary, getAssetSymbol("coin"))]
  }));
}
async function runGuess(prisma, guildId, userId, guess, rewardsEnabled = true) {
  const answer = randomInt(1, 6);
  const won = guess === answer;
  await recordGuessResult(prisma, guildId, userId, won);
  const result = won && rewardsEnabled ? await awardGameReward(prisma, guildId, userId, GUESS_REWARD, { type: "guess_reward", cooldownMs: GUESS_REWARD_COOLDOWN_MS }) : null;
  return renderGuess(guess, answer, result, userId, rewardsEnabled);
}
export async function runCoinflip(prisma, guildId, call, userId, rewardsEnabled = true, now = new Date()) {
  if (call !== "heads" && call !== "tails") throw new RangeError("Choose heads or tails.");
  const result = randomInt(2) === 0 ? "heads" : "tails";
  const won = call === result;
  await recordGameResult(prisma, guildId, userId, "coinflip", won ? "win" : "loss");
  const reward = won && rewardsEnabled
    ? await awardGameReward(prisma, guildId, userId, GUESS_REWARD, {
      type: "coinflip_reward",
      cooldownMs: GUESS_REWARD_COOLDOWN_MS,
      now
    })
    : null;
  return renderCoinflip(call, result, reward, userId, rewardsEnabled);
}
export async function runRps(prisma, guildId, playerChoice, userId, rewardsEnabled = true, now = new Date()) {
  const botChoice = CHOICES[randomInt(CHOICES.length)];
  const outcome = playerChoice === botChoice ? "tie" : BEATS[playerChoice] === botChoice ? "win" : "loss";
  await recordGameResult(prisma, guildId, userId, "rps", outcome);
  const reward = outcome === "win" && rewardsEnabled
    ? await awardGameReward(prisma, guildId, userId, GUESS_REWARD, {
      type: "rps_reward",
      cooldownMs: GUESS_REWARD_COOLDOWN_MS,
      now
    })
    : null;
  return renderRps(playerChoice, botChoice, userId, reward, rewardsEnabled);
}
export async function handleGameComponent(interaction, { prisma, settings } = {}) {
  const unavailable = async () => {
    await interaction.reply({
      content: "That Avero control is no longer available. Run the command again to open a fresh panel.",
      flags: MessageFlags.Ephemeral
    });
    return true;
  };
  const parsed = readComponentId(interaction.customId);
  if (!parsed) return unavailable();
  if (parsed.userId !== interaction.user.id) {
    await interaction.reply({ content: "These controls belong to the person who opened this Avero panel. Run the command to open your own.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (!interaction.guildId) {
    await interaction.reply({ content: "Avero games and currency are available inside a server.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (!prisma) throw new Error("Game component requires a database client.");
  let payload;
  switch (parsed.action) {
    case "games": payload = renderGames(interaction.user.id); break;
    case "shop": payload = await renderShop(prisma, interaction.guildId, interaction.user.id); break;
    case "shop_page": {
      const [category, pageText] = String(parsed.arg ?? "").split(":");
      const page = Number(pageText);
      if (!Number.isInteger(page) || page < 0 || page > 100) return unavailable();
      payload = await renderShop(prisma, interaction.guildId, interaction.user.id, page, category);
      break;
    }
    case "shop_category": {
      if (!interaction.isStringSelectMenu() || !interaction.values?.[0]) return unavailable();
      payload = await renderShop(prisma, interaction.guildId, interaction.user.id, 0, interaction.values[0]);
      break;
    }
    case "collections": payload = await renderCollectionSets(prisma, interaction.guildId, interaction.user.id); break;
    case "titles_page": {
      const page = Number(parsed.arg);
      if (!Number.isInteger(page) || page < 0 || page > 100) return unavailable();
      const titlePayload = await renderTitlesPage(prisma, interaction.guildId, interaction.user, interaction.user.id, page);
      await interaction.update(titlePayload);
      return true;
    }
    case "achievements_page": {
      const [targetId, pageText] = parsed.arg.split(":");
      const page = Number(pageText);
      if (!targetId || !Number.isInteger(page) || page < 0 || page > 100) return unavailable();
      const target = await interaction.client.users.fetch(targetId);
      const achievementPayload = await renderAchievementsPage(prisma, interaction.guildId, target, interaction.user.id, page);
      await interaction.update(achievementPayload);
      return true;
    }
    case "collections_page": {
      const page = Number(parsed.arg);
      if (!Number.isInteger(page) || page < 0 || page > 100) return unavailable();
      payload = await renderCollectionSets(prisma, interaction.guildId, interaction.user.id, interaction.user.id, page);
      break;
    }
    case "inventory": {
      const page = Number(parsed.arg ?? 0);
      if (!Number.isInteger(page) || page < 0 || page > 100) return unavailable();
      payload = await renderInventory(prisma, interaction.guildId, interaction.user.id, page);
      break;
    }
    case "collection_page":
    case "collection_first":
    case "collection_prev":
    case "collection_next":
    case "collection_last": {
      const page = Number(parsed.arg);
      if (!Number.isInteger(page) || page < 0 || page > 100) {
        await interaction.reply({ content: "That collection page is invalid.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await renderInventory(prisma, interaction.guildId, interaction.user.id, page);
      break;
    }
    case "shop_color": {
      const [itemId, colorText] = String(parsed.arg ?? "").split(":");
      const color = Number(colorText);
      if (!PROFILE_ACCENTS.includes(color)) return unavailable();
      payload = await renderItemDetails(prisma, interaction.guildId, interaction.user.id, itemId, 0, "shop", color);
      break;
    }
    case "item": {
      const parts = parsed.arg.split(":");
      const itemId = parts[0];
      const page = Number(parts[1] ?? 0);
      const source = parts[2] === "shop" ? "shop" : "inventory";
      payload = await renderItemDetails(prisma, interaction.guildId, interaction.user.id, itemId, Number.isInteger(page) && page >= 0 ? page : 0, source);
      break;
    }
    case "balance": payload = await renderBalance(prisma, interaction.guildId, interaction.user.id); break;
    case "work": payload = await runWork(prisma, interaction.guildId, interaction.user.id); break;
    case "work_page": {
      const page = Number(parsed.arg);
      if (!Number.isInteger(page) || page < 0 || page > 100) return unavailable();
      payload = await renderWorkJobsPage(interaction.user.id, page);
      break;
    }
    case "scavenge": payload = await runScavenge(prisma, interaction.guildId, interaction.user.id, parsed.arg || null); break;
    case "daily":
      payload = renderDaily(await claimDailyReward(prisma, interaction.guildId, interaction.user.id, { amount: DAILY_REWARD, cooldownMs: DAILY_COOLDOWN_MS }), interaction.user.id);
      break;
    case "equip_badge": {
      const item = SHOP_ITEMS.find((candidate) => candidate.id === parsed.arg);
      if (!item || item.category !== "badges") {
        await interaction.reply({ content: "That badge is no longer available.", flags: MessageFlags.Ephemeral });
        return true;
      }
      const result = await equipProfileBadge(prisma, interaction.guildId, interaction.user.id, item.id);
      if (!result.equipped) {
        await interaction.reply({ content: result.reason === "showcase_full"
          ? "Your profile already showcases five badges. Remove one in your profile settings before adding another."
          : "You can only equip a badge you own. Unlock it in the shop first.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await renderItemDetails(prisma, interaction.guildId, interaction.user.id, item.id, 0, "inventory");
      break;
    }
    case "unequip_badge": {
      await unequipProfileBadge(prisma, interaction.guildId, interaction.user.id, parsed.arg);
      payload = await renderItemDetails(prisma, interaction.guildId, interaction.user.id, parsed.arg, 0, "inventory");
      break;
    }
    case "equip_frame": {
      const result = await equipProfileFrame(prisma, interaction.guildId, interaction.user.id, parsed.arg);
      if (!result.equipped) {
        await interaction.reply({ content: "You can only equip a profile frame you own. Unlock it in the shop first.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await renderItemDetails(prisma, interaction.guildId, interaction.user.id, parsed.arg, 0, "inventory");
      break;
    }
    case "unequip_frame": {
      await unequipProfileFrame(prisma, interaction.guildId, interaction.user.id);
      payload = await renderItemDetails(prisma, interaction.guildId, interaction.user.id, parsed.arg, 0, "inventory");
      break;
    }
    case "equip_avatar_decoration":
    case "unequip_avatar_decoration": {
      const itemId = parsed.action === "unequip_avatar_decoration" ? null : parsed.arg;
      const result = await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { equippedAvatarDecorationId: itemId });
      if (!result.updated) {
        await interaction.reply({ content: "You can only equip an avatar decoration you own.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await renderItemDetails(prisma, interaction.guildId, interaction.user.id, parsed.arg, 0, "inventory");
      break;
    }
    case "profile_accent_select": {
      if (!interaction.isStringSelectMenu()) return unavailable();
      const color = Number(interaction.values[0]);
      if (!PROFILE_ACCENTS.includes(color)) return unavailable();
      await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileAccentColor: color });
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "cosmetic_accent_select": {
      if (!interaction.isStringSelectMenu()) return unavailable();
      const color = Number(interaction.values[0]);
      if (!PROFILE_ACCENTS.includes(color)) return unavailable();
      await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileAccentColor: color });
      const [itemId, source] = interaction.customId.split("|")[3].split(":");
      payload = await renderItemDetails(prisma, interaction.guildId, interaction.user.id, itemId, 0, source === "shop" ? "shop" : "inventory");
      break;
    }
    case "profile_banner_select": {
      if (!interaction.isStringSelectMenu() || !PROFILE_BANNERS.includes(interaction.values[0])) return unavailable();
      await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, {
        profileBanner: interaction.values[0],
        profileBannerImage: null,
        profileBannerImageType: null
      });
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "profile_style_select": {
      if (!interaction.isStringSelectMenu()) return unavailable();
      const [kind, itemId] = String(interaction.values[0] ?? "").split(":");
      if (kind === "page") {
        const nextPage = Number(itemId);
        if (!Number.isSafeInteger(nextPage) || nextPage < 0) return unavailable();
        payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user, interaction.user.id, true, nextPage);
        break;
      }
      if (kind === "frame") {
        const result = itemId === "none"
          ? (await unequipProfileFrame(prisma, interaction.guildId, interaction.user.id), { equipped: true })
          : await equipProfileFrame(prisma, interaction.guildId, interaction.user.id, itemId);
        if (!result.equipped) {
          await interaction.reply({ content: "You can only equip a profile frame you own.", flags: MessageFlags.Ephemeral });
          return true;
        }
      } else if (kind === "deco") {
        const result = await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, {
          equippedAvatarDecorationId: itemId === "none" ? null : itemId
        });
        if (!result.updated) {
          await interaction.reply({ content: "You can only equip an avatar decoration you own.", flags: MessageFlags.Ephemeral });
          return true;
        }
      } else return unavailable();
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "profile_title_select": {
      if (!interaction.isStringSelectMenu()) return unavailable();
      const titleId = interaction.values[0] === "none" ? null : interaction.values[0];
      const result = await equipMemberTitle(prisma, interaction.guildId, interaction.user.id, titleId);
      if (!result.equipped) {
        await interaction.reply({ content: "You need to unlock that title before equipping it.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "profile_badges_select": {
      if (!interaction.isStringSelectMenu()) return unavailable();
      const badgeIds = interaction.values.filter((id) => id !== "none");
      const result = await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileShowcaseBadgeIds: badgeIds });
      if (!result.updated) {
        await interaction.reply({ content: "Only badges you've unlocked through achievements can be showcased.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "profile_bio":
      await showProfileBioModal(interaction);
      return true;
    case "profile_accent": {
      const profile = await getMemberProfile(prisma, interaction.guildId, interaction.user.id);
      const current = PROFILE_ACCENTS.indexOf(profile?.profileAccentColor ?? PROFILE_ACCENTS[0]);
      const next = PROFILE_ACCENTS[(current + 1) % PROFILE_ACCENTS.length];
      await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileAccentColor: next });
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "profile_banner": {
      const profile = await getMemberProfile(prisma, interaction.guildId, interaction.user.id);
      const current = PROFILE_BANNERS.indexOf(profile?.profileBanner ?? "midnight");
      const next = PROFILE_BANNERS[(current + 1) % PROFILE_BANNERS.length];
      await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileBanner: next });
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "profile_avatar": {
      const purchases = await getCurrencyPurchases(prisma, interaction.guildId, interaction.user.id);
      const owned = purchases.map((purchase) => purchase.itemId).filter((id) => PROFILE_DECORATIONS.includes(id));
      const profile = await getMemberProfile(prisma, interaction.guildId, interaction.user.id);
      const options = [null, ...owned];
      const current = options.indexOf(profile?.equippedAvatarDecorationId ?? null);
      const next = options[(current + 1) % options.length];
      if (next && !owned.length) {
        await interaction.reply({ content: "Unlock an avatar decoration in /shop first.", flags: MessageFlags.Ephemeral });
        return true;
      }
      await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { equippedAvatarDecorationId: next });
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "profile_frame": {
      const purchases = await getCurrencyPurchases(prisma, interaction.guildId, interaction.user.id);
      const owned = purchases.map((purchase) => purchase.itemId).filter((id) => PROFILE_FRAME_IDS.includes(id));
      const profile = await getMemberProfile(prisma, interaction.guildId, interaction.user.id);
      const options = [null, ...owned];
      const current = options.indexOf(profile?.equippedFrameItemId ?? null);
      const next = options[(current + 1) % options.length];
      if (next) await equipProfileFrame(prisma, interaction.guildId, interaction.user.id, next);
      else await unequipProfileFrame(prisma, interaction.guildId, interaction.user.id);
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "profile_badges": {
      const purchases = await getCurrencyPurchases(prisma, interaction.guildId, interaction.user.id);
      const owned = purchases.map((purchase) => purchase.itemId)
        .filter((id) => SHOP_ITEMS.some((item) => item.id === id && item.category === "badges")).slice(0, 5);
      const profile = await getMemberProfile(prisma, interaction.guildId, interaction.user.id);
      const current = Array.isArray(profile?.profileShowcaseBadgeIds) && profile.profileShowcaseBadgeIds.length
        ? profile.profileShowcaseBadgeIds
        : (profile?.equippedBadgeItemId ? [profile.equippedBadgeItemId] : []);
      const same = current.length === owned.length && current.every((id, index) => id === owned[index]);
      await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileShowcaseBadgeIds: same ? [] : owned });
      payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
      break;
    }
    case "buy": {
      const [itemId, colorText] = String(parsed.arg ?? "").split(":");
      const item = SHOP_ITEMS.find((candidate) => candidate.id === itemId);
      const color = Number(colorText);
      if (!item || (item.category === "cosmetics" && !PROFILE_ACCENTS.includes(color))) {
        await interaction.reply({ content: "That item or colour option is no longer available. Open its preview again.", flags: MessageFlags.Ephemeral });
        return true;
      }
      const result = await purchaseCurrencyItem(prisma, interaction.guildId, interaction.user.id, item.id, item.price, { currency: item.currency ?? "coins" });
      if (result.purchased && item.category === "cosmetics") {
        await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileAccentColor: color });
      }
      payload = renderBuy(result, item, interaction.user.id);
      break;
    }
    case "mine_start": {
      const oreByTile = Array(MINE_SIZE * MINE_SIZE).fill(null);
      const oreTypes = Object.keys(ORE_VALUES);
      for (let i = 0; i < 5; i++) {
        let tile;
        do { tile = randomInt(oreByTile.length); } while (oreByTile[tile] !== null);
        oreByTile[tile] = oreTypes[randomInt(oreTypes.length)];
      }
      const session = await createGameSession(prisma, interaction.guildId, interaction.user.id, "mine", { oreByTile, revealed: Array(oreByTile.length).fill(false) }, { expiresInMs: 120_000 });
      const buttons = Array.from({ length: oreByTile.length }, (_, tile) => button(interaction.user.id, "mine_pick", "▫️", session.id + ":" + tile, ButtonStyle.Secondary));
      payload = gamePayload(createGamePanel({
        title: "Mine Tiles",
        eyebrow: "MINI-GAME • FREE PLAY",
        description: "Choose one tile in the 5×5 grid. Hidden ores give small virtual coin rewards. No wagers.",
        buttons, footer: "ONE PICK • ROUND EXPIRES IN 2 MINUTES"
      }));
      break;
    }
    case "mine_pick": {
      const [sessionId, tileText] = parsed.arg.split(":");
      const tile = Number(tileText);
      if (!sessionId || !Number.isInteger(tile) || tile < 0 || tile >= MINE_SIZE * MINE_SIZE) return unavailable();
      const session = await getActiveGameSession(prisma, interaction.guildId, interaction.user.id, sessionId);
      if (!session || session.gameId !== "mine") {
        await interaction.reply({ content: "That mine round expired or was already played. Start a fresh round.", flags: MessageFlags.Ephemeral });
        return true;
      }
      const turn = resolveMineTurn({ tile, revealed: session.payload.revealed, oreByTile: session.payload.oreByTile });
      const rewardValue = turn.value;
      const rewardsEnabled = settings?.currencyEnabled !== false;
      const result = rewardValue > 0 && rewardsEnabled
        ? await settleGameSessionReward(prisma, interaction.guildId, interaction.user.id, sessionId, rewardValue, { type: "mine_reward", activityType: "mine_play", cooldownMs: GUESS_REWARD_COOLDOWN_MS })
        : await completeGameSession(prisma, interaction.guildId, interaction.user.id, sessionId, { activityType: "mine_play" });
      if (rewardValue > 0 && rewardsEnabled && !result.awarded && result.reason === "cooldown") await completeGameSession(prisma, interaction.guildId, interaction.user.id, sessionId, { activityType: "mine_play" });
      if (rewardValue > 0 && rewardsEnabled && !result.awarded && result.reason !== "cooldown") {
        await interaction.reply({ content: "That round could not be settled. Start a fresh round.", flags: MessageFlags.Ephemeral });
        return true;
      }
      if ((rewardValue === 0 || !rewardsEnabled) && result.count !== 1) {
        await interaction.reply({ content: "That round expired or was already played. Start a fresh round.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = gamePayload(createGamePanel({
        title: rewardValue > 0 ? "Ore uncovered!" : "Empty tile",
        eyebrow: "MINE TILES",
        description: rewardValue > 0 ? "**" + turn.ore + "** ore! " + (result.awarded ? "**+" + rewardValue + " coins** added to your wallet." : !rewardsEnabled ? "Currency rewards are paused in this server; no coins were added." : "") : "No ore here. No coins lost.",
        footer: "FREE PLAY • NO WAGERS",
        buttons: [button(interaction.user.id, "mine_start", "Mine again", "", ButtonStyle.Primary), ...navButtons(interaction.user.id, true).slice(0, 2)]
      }));
      break;
    }
    case "pattern_start":
    case "pattern_restart": {
      const sequence = createPatternSequence(3);
      const session = await createGameSession(prisma, interaction.guildId, interaction.user.id, "pattern_forge", { sequence, round: 1 }, { expiresInMs: 120_000 });
      payload = patternForgeRoundPayload(interaction.user.id, session);
      break;
    }
    case "pattern_pick": {
      const [sessionId, choiceText] = String(parsed.arg ?? "").split(":");
      const choice = Number(choiceText);
      if (!sessionId || !Number.isInteger(choice) || choice < 0 || choice >= PATTERN_SYMBOLS.length) return unavailable();
      const session = await getActiveGameSession(prisma, interaction.guildId, interaction.user.id, sessionId);
      if (!session || session.gameId !== "pattern_forge" || !Array.isArray(session.payload?.sequence)) {
        await interaction.reply({ content: "That Pattern Forge round expired or was already answered. Run /pattern for a fresh challenge.", flags: MessageFlags.Ephemeral });
        return true;
      }
      const correct = checkPatternChoice(session.payload.sequence, choice);
      const completion = await completeGameSession(prisma, interaction.guildId, interaction.user.id, sessionId, {
        activityType: correct ? "pattern_forge_round" : "pattern_forge_play"
      });
      if (completion.count !== 1) {
        await interaction.reply({ content: "That round was already answered. Run /pattern to start again.", flags: MessageFlags.Ephemeral });
        return true;
      }
      if (!correct) {
        payload = gamePayload(createGamePanel({
          title: "Pattern ended",
          eyebrow: "PATTERN FORGE",
          description: "The next symbol was **" + PATTERN_SYMBOLS[session.payload.sequence.at(-1)] + "**. You reached round **" + session.payload.round + "** and completed **" + Math.max(0, session.payload.round - 1) + "** rounds correctly.",
          buttons: [button(interaction.user.id, "pattern_restart", "Try again", "", ButtonStyle.Primary)],
          footer: "YOUR CORRECT ROUNDS COUNT TOWARD THE EXISTING LEADERBOARD"
        }));
        break;
      }
      if (session.payload.sequence.length >= 32) {
        payload = gamePayload(createGamePanel({
          title: "Pattern mastered!",
          eyebrow: "PATTERN FORGE",
          description: "You completed all 30 rounds. Outstanding sequence memory.",
          buttons: [button(interaction.user.id, "pattern_restart", "Play again", "", ButtonStyle.Primary)],
          footer: "YOUR CORRECT ROUNDS COUNT TOWARD THE EXISTING LEADERBOARD"
        }));
        break;
      }
      const nextSequence = [...session.payload.sequence, randomInt(0, PATTERN_SYMBOLS.length)];
      const nextSession = await createGameSession(prisma, interaction.guildId, interaction.user.id, "pattern_forge", {
        sequence: nextSequence,
        round: session.payload.round + 1
      }, { expiresInMs: 120_000 });
      payload = patternForgeRoundPayload(interaction.user.id, nextSession);
      break;
    }
    case "pick3_start": {
      const star = randomInt(1, 4);
      const session = await createGameSession(prisma, interaction.guildId, interaction.user.id, "pick3", { star }, { expiresInMs: 120_000 });
      payload = gamePayload(createGamePanel({
        title: "Pick the Star",
        eyebrow: "MINI-GAME • FREE PLAY",
        description: "Three doors, one hidden star. Choose once before the session expires. No wagers.",
        buttons: [1, 2, 3].map((choice) => button(interaction.user.id, "pick3", "Door " + choice, session.id + ":" + choice, ButtonStyle.Primary, choice === 1 ? "🚪" : choice === 2 ? "🚪" : "🚪"))
      }));
      break;
    }
    case "pick3": {
      const [sessionId, choiceText] = parsed.arg.split(":");
      const choice = Number(choiceText);
      if (!sessionId || !Number.isInteger(choice) || choice < 1 || choice > 3) return unavailable();
      const session = await getActiveGameSession(prisma, interaction.guildId, interaction.user.id, sessionId);
      if (!session || session.gameId !== "pick3") {
        await interaction.reply({ content: "That round expired or was already played. Start a fresh round.", flags: MessageFlags.Ephemeral });
        return true;
      }
      const won = choice === session.payload.star;
      const rewardsEnabled = settings?.currencyEnabled !== false;
      const result = won && rewardsEnabled
        ? await settleGameSessionReward(prisma, interaction.guildId, interaction.user.id, sessionId, 8, { type: "pick3_reward", activityType: "pick3_play", cooldownMs: GUESS_REWARD_COOLDOWN_MS })
        : await completeGameSession(prisma, interaction.guildId, interaction.user.id, sessionId, { activityType: "pick3_play" });
      if ((!won || !rewardsEnabled) && result.count !== 1) {
        await interaction.reply({ content: "That round expired or was already played. Start a fresh round.", flags: MessageFlags.Ephemeral });
        return true;
      }
      const awarded = won && result.awarded;
      if (won && rewardsEnabled && !awarded && result.reason !== "cooldown") {
        await interaction.reply({ content: "That round could not be settled because it is no longer available. Start a fresh round.", flags: MessageFlags.Ephemeral });
        return true;
      }
      if (won && rewardsEnabled && !awarded && result.reason === "cooldown") {
        await completeGameSession(prisma, interaction.guildId, interaction.user.id, sessionId, { activityType: "pick3_play" });
      }
      payload = gamePayload(createGamePanel({
        title: won ? "Star found!" : "Empty door",
        eyebrow: "PICK THE STAR",
        description: won ? "You found the star! " + (awarded ? "**+8 coins** added to your wallet." : !rewardsEnabled ? "Currency rewards are paused in this server; no coins were added." : "") : "No star behind that door. No coins lost.",
        footer: "FREE PLAY • NO WAGERS",
        buttons: [button(interaction.user.id, "pick3_start", "Play again", "", ButtonStyle.Primary), ...navButtons(interaction.user.id, true).slice(0, 2)]
      }));
      break;
    }
    case "guess": {
      const guess = Number(parsed.arg);
      if (!Number.isInteger(guess) || guess < 1 || guess > 5) {
        await interaction.reply({ content: "Choose a number from 1 to 5.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await runGuess(prisma, interaction.guildId, interaction.user.id, guess, settings?.currencyEnabled !== false);
      break;
    }
    case "coinflip":
      if (parsed.arg !== "heads" && parsed.arg !== "tails") {
        await interaction.reply({ content: "Choose heads or tails.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await runCoinflip(prisma, interaction.guildId, parsed.arg, interaction.user.id, settings?.currencyEnabled !== false);
      break;
    case "vault": {
      const purchases = prisma.currencyPurchase?.findMany
        ? await getCurrencyPurchases(prisma, interaction.guildId, interaction.user.id)
        : [];
      const hasNotebook = purchases.some((purchase) => purchase.itemId === "field_notebook");
      payload = renderVaultChallenge(createVaultChallenge(interaction.guildId), interaction.user.id, { hasNotebook, rewardsEnabled: settings?.currencyEnabled !== false });
      break;
    }
    case "rps":
      if (!CHOICES.includes(parsed.arg)) {
        await interaction.reply({ content: "Choose rock, paper, or scissors.", flags: MessageFlags.Ephemeral });
        return true;
      }
      payload = await runRps(prisma, interaction.guildId, parsed.arg, interaction.user.id, settings?.currencyEnabled !== false);
      break;
    default: return unavailable();
  }
  await interaction.update({
    flags: payload.flags ?? MessageFlags.IsComponentsV2,
    components: payload.components,
    files: payload.files ?? [],
    attachments: []
  });
  if (payload.promotionAnnouncement) {
    const announcement = payload.promotionAnnouncement;
    if (typeof announcement.content === "string" && announcement.content.length && interaction.channel?.send) {
      await interaction.channel.send({
        content: announcement.content,
        ...(announcement.allowedMentions ? { allowedMentions: announcement.allowedMentions } : {})
      });
    }
  }
  return true;
}
