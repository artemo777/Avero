import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Runtime registry for custom emojis available to Avero across its shared servers.
 * Match complete name tokens so "common" never matches "uncommon".
 */
const PURPOSE_ALIASES = Object.freeze({
  coin: ["avero_coin_hand", "avero_piggy_bank", "avero_bank", "avero_payment", "avero_money_cycle", "avero_trend_up", "goldenspincoin", "coin", "coins", "currency", "money", "gold", "wallet"],
  "gem-currency": ["avero_gem_donation", "orbsparklegemstone", "gem_currency", "currency_gem", "crystal", "diamond", "gem"],
  "gem-common": ["orbsparklegemstone", "gem_common", "common_gem", "common"],
  "gem-rare": ["orbsparklegemstone", "gem_rare", "rare_gem", "rare"],
  "gem-epic": ["orbsparklegemstone", "gem_epic", "epic_gem", "epic"],
  "gem-legendary": ["orbsparklegemstone", "gem_legendary", "legendary_gem", "mythic_gem", "legendary", "mythic"],
  badge: ["avero_award", "avero_verified_badge", "bughunter", "badge", "medal", "achievement"],
  bughunter: ["bughunter"],
  "staff-member": ["staff"],
  check: ["avero_shield_check", "avero_verified_badge", "check"],
  bullet: ["easydot_ids"],
  "reward-sparkle": ["avero_sparkle_burst", "avero_sparkle_cluster", "avero_star", "avero_lightning", "avero_flame", "sparkle1", "reward", "sparkle", "star", "shiny", "milestone"],
  loader: ["avero_refresh", "avero_hourglass", "avero_clock", "avero_stopwatch", "timersand", "loading", "loader", "spinner", "timer"],
  timer: ["avero_stopwatch", "avero_clock", "avero_hourglass", "timer"],
  cooldown: ["avero_hourglass", "avero_stopwatch", "avero_clock", "timersand", "timer"],
  "brand-mark-svg": ["icon", "brand", "logo", "brand_mark", "avero_logo"],
  success: ["avero_shield_check", "avero_verified_badge", "avero_thumbs_up", "verify", "check", "success", "tick", "yes"],
  win: ["avero_trophy", "avero_award", "avero_party_face", "platewwin", "win", "winner"],
  error: ["slow_siren", "avero_warning", "error", "cross", "fail"],
  warning: ["avero_warning", "avero_shield", "exclamation", "slow_siren", "warning", "alert", "caution"],
  info: ["avero_lightbulb", "icon", "info", "information"],
  game: ["avero_atom", "avero_grid", "avero_target", "duck_lesgo", "game", "controller", "gaming"],
  profile: ["avero_identity_card", "avero_user", "icon", "profile", "user", "member"],
  crown: ["avero_trophy", "avero_award", "avero_star", "crown", "winner", "top"],
  shop: ["avero_shopping_cart", "avero_payment", "shop", "store", "shopping", "cart"],
  inventory: ["avero_folder", "avero_document", "avero_list", "avero_verified_folder", "bag", "inventory", "backpack", "collection"],
  daily: ["avero_calendar", "avero_stopwatch", "avero_flame", "timer", "daily", "calendar", "gift", "streak"],
  contracts: ["avero_checklist", "avero_verified_folder", "avero_document", "verify", "contract", "contracts", "quest", "mission"],
  work: ["avero_tools", "avero_document", "avero_bank", "timersand", "work", "toolbox", "briefcase", "career"],
  scavenge: ["avero_globe_share", "avero_wind", "avero_arrow_right", "scavenge", "search", "magnifying_glass", "explore"],
  guess: ["avero_target", "guess", "target", "dart", "bullseye"],
  vault: ["avero_key", "unlock", "vault", "lock", "safe"],
  unlock: ["avero_key", "unlock", "key"],
  collections: ["avero_grid", "avero_star", "crown", "collections", "collection", "atlas", "map"],
  settings: ["avero_settings", "avero_tools", "avero_palette", "adminroleicon", "settings", "tools", "wrench", "gear", "configuration"],
  rock: ["rock", "fist"],
  paper: ["paper", "hand"],
  scissors: ["scissors", "shears"],
  neon_badge: ["icon", "neon_badge", "avero_pin", "enamel_pin", "pin"],
  vault_badge: ["unlock", "vault_badge", "archive_key", "vault_key", "key"],
  starlight_badge: ["sparkle1", "starlight_badge", "signal_badge", "signal_pin", "signal"],
  moonlit_token: ["moonlit_token", "avero_hoodie", "hoodie", "sweatshirt"],
  prism_crown: ["crown", "prism_crown", "profile_frame", "frame"],
  avero_relic: ["platewwin", "avero_relic", "founders_medal", "medal"],
  support: ["avero_megaphone", "dmforsupport_ids", "support", "helpdesk"],
  "money-request": ["avero_handshake", "avero_payment", "trade_ids", "transaction", "transfer"],
  admin: ["avero_shield", "adminroleicon", "admin", "administrator"],
  moderator: ["avero_shield_check", "bluemodroleicon", "moderator", "mod"],
  staff: ["staffroleicon", "staff"],
  "staff-alert": ["avero_warning", "alertastaff2000", "slow_siren"],
  diagnostics: ["avero_analytics", "avero_code", "avero_cloud_network", "bhacker", "debug", "diagnostics"],
  ai: ["avero_atom", "avero_lightbulb", "avero_code", "avero_cloud_network"],
  analytics: ["avero_analytics", "avero_trend_up"],
  reputation: ["avero_heart", "avero_thumbs_up", "heart", "reputation"],
  "reputation-positive": ["avero_thumbs_up", "thumbs_up", "positive_rep", "rep_positive", "upvote"],
  "reputation-negative": ["avero_thumbs_down", "thumbs_down", "negative_rep", "rep_negative", "downvote"],
  "accent-violet": ["avero_accent_violet"],
  "accent-mint": ["avero_accent_mint"],
  "accent-sky": ["avero_accent_sky"],
  "accent-coral": ["avero_accent_coral"],
  "accent-rose": ["avero_accent_rose"],
  "accent-gold": ["avero_accent_gold"],
  "accent-graphite": ["avero_accent_graphite"],
  "accent-pearl": ["avero_accent_pearl"],
  "accent-amethyst": ["avero_accent_amethyst"],
  "accent-glacier": ["avero_accent_glacier"],
  "accent-lagoon": ["avero_accent_lagoon"],
  "accent-orchid": ["avero_accent_orchid"],
  "accent-citron": ["avero_accent_citron"],
  "accent-verdant": ["avero_accent_verdant"],
  "accent-ruby": ["avero_accent_ruby"],
  "accent-sapphire": ["avero_accent_sapphire"],
  "accent-lilac": ["avero_accent_lilac"],
  "accent-blush": ["avero_accent_blush"],
  "accent-jade": ["avero_accent_jade"],
  "accent-amber": ["avero_accent_amber"],
  "accent-azure": ["avero_accent_azure"],
  "accent-wisteria": ["avero_accent_wisteria"],
  "accent-ice": ["avero_accent_ice"],
  "accent-bronze": ["avero_accent_bronze"],
  welcome: ["avero_party_face", "avero_handshake", "wavey"],
  celebration: ["avero_party_face", "avero_sparkle_burst", "rainbowwemoji", "platewwin", "duck_lesgo"],
  announcement: ["avero_megaphone"],
  palette: ["avero_palette"],
  "pagination-next": ["avero_chevrons_right", "avero_arrow_right"],
  "pagination-previous": ["avero_chevrons_left", "avero_arrow_down"],
  vip: ["avero_star", "vipgif"],
});

const emojiContext = new AsyncLocalStorage();
const guildEmojiRegistries = new Map();
let availableEmojis = [];
const normalize = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const tokens = (value) => normalize(value).split("_").filter(Boolean);
const markup = (emoji) => "<" + (emoji.animated ? "a" : "") + ":" + emoji.name + ":" + emoji.id + ">";

export function runWithGuildEmojiContext(guildId, callback) {
  if (typeof callback !== "function") throw new TypeError("An emoji context callback is required.");
  return emojiContext.run(typeof guildId === "string" && guildId ? guildId : null, callback);
}

function currentEmojiRegistry() {
  const guildId = emojiContext.getStore();
  return guildId ? (guildEmojiRegistries.get(guildId) ?? []) : availableEmojis;
}

function sequenceIndex(haystack, needle) {
  if (!needle.length || needle.length > haystack.length) return -1;
  for (let index = 0; index <= haystack.length - needle.length; index += 1) {
    if (needle.every((token, offset) => haystack[index + offset] === token)) return index;
  }
  return -1;
}

export function setServerEmojis(emojis, guildId = emojiContext.getStore()) {
  const normalized = [...(emojis ?? [])]
    .filter((emoji) => emoji && emoji.available !== false && emoji.id && emoji.name)
    .map((emoji) => ({ id: String(emoji.id), name: String(emoji.name), animated: Boolean(emoji.animated), normalized: normalize(emoji.name) }))
    .filter((emoji, index, all) => all.findIndex((candidate) => candidate.id === emoji.id) === index);
  if (typeof guildId === "string" && guildId) guildEmojiRegistries.set(guildId, normalized);
  else availableEmojis = normalized;
  return normalized.length;
}

export function removeServerEmojis(guildId) {
  if (typeof guildId !== "string" || !guildId) return false;
  return guildEmojiRegistries.delete(guildId);
}

export function getServerEmoji(purpose, fallback = "") {
  const aliases = PURPOSE_ALIASES[purpose] ?? [normalize(purpose)];
  const ranked = currentEmojiRegistry().map((emoji) => {
    const emojiTokens = tokens(emoji.normalized);
    let score = 0;
    for (const [aliasIndex, value] of aliases.entries()) {
      const alias = normalize(value);
      const aliasTokens = tokens(alias);
      if (!alias) continue;
      const priority = aliases.length - aliasIndex;
      if (emoji.normalized === alias) score = Math.max(score, 10000 + priority * 100 + alias.length);
      else {
        const index = sequenceIndex(emojiTokens, aliasTokens);
        if (index >= 0) {
          const edgeMatch = index === 0 || index + aliasTokens.length === emojiTokens.length;
          score = Math.max(score, (edgeMatch ? 5000 : 3000) + priority * 100 + aliasTokens.length * 10 + alias.length);
        }
      }
    }
    return { emoji, score };
  }).filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.emoji.name.localeCompare(b.emoji.name) || a.emoji.id.localeCompare(b.emoji.id));
  return ranked.length ? markup(ranked[0].emoji) : fallback;
}

/** Resolve one supplied Flaticon icon by its registry key (for example "lightbulb"). */
export function getFlaticonEmoji(name, fallback = "") {
  const key = normalize(name);
  if (!key) return fallback;
  return getServerEmoji("avero_" + key, fallback);
}

export function listServerEmojis() {
  return currentEmojiRegistry().map(({ id, name, animated }) => ({ id, name, animated }));
}
