const DEFAULTS = Object.freeze({
  gamesEnabled: true, currencyEnabled: true, dailyReward: 100,
  workMinReward: 60, workMaxReward: 120,
  boosterRoleId: null, funderRoleId: null, voterRoleId: null, roleBonusRules: [], commandRolePermissions: [],
  profileName: null, profileBio: null, profileTheme: "violet", introSettings: { title: "Hey, I'm Avero.", description: "Games, coins, collectibles. The good stuff.", buttons: [] }, creatorBoostSettings: { enabled: true, applicationChannelId: null, showcaseChannelId: null, reviewerRoleIds: [] }
});
const ROLE_FIELDS = new Set(["boosterRoleId", "funderRoleId", "voterRoleId"]);
const BOOLEAN_FIELDS = new Set(["gamesEnabled", "currencyEnabled"]);
const TEXT_LIMITS = Object.freeze({ profileName: 32, profileBio: 190 });
const THEMES = new Set(["violet", "ocean", "sunset", "mint", "mono"]);
const INTEGER_LIMITS = Object.freeze({
  dailyReward: [1, 100000], workMinReward: [1, 100000], workMaxReward: [1, 100000]
});
function requireGuildId(guildId) {
  if (typeof guildId !== "string" || !/^\d{17,20}$/.test(guildId)) throw new TypeError("guildId must be a valid Discord server ID.");
  return guildId;
}
function validateSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Guild settings must be an object.");
  const data = {};
  for (const [field, value] of Object.entries(input)) {
    if (BOOLEAN_FIELDS.has(field)) {
      if (typeof value !== "boolean") throw new TypeError(field + " must be true or false.");
      data[field] = value;
    } else if (INTEGER_LIMITS[field]) {
      const [min, max] = INTEGER_LIMITS[field];
      if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(field + " must be between " + min + " and " + max + ".");
      data[field] = value;
    } else if (ROLE_FIELDS.has(field)) {
      if (value !== null && (typeof value !== "string" || !/^\d{17,20}$/.test(value))) throw new TypeError(field + " must be a valid Discord role ID or blank.");
      data[field] = value;
    } else if (TEXT_LIMITS[field]) {
      if (value !== null && (typeof value !== "string" || value.length > TEXT_LIMITS[field])) throw new TypeError(field + " must be text up to " + TEXT_LIMITS[field] + " characters.");
      data[field] = value?.trim() || null;
    } else if (field === "roleBonusRules") {
      if (!Array.isArray(value) || value.length > 50) throw new TypeError("roleBonusRules must be an array of up to 50 role or user rules.");
      const seen = new Set();
      data[field] = value.map((rule) => {
        if (!rule || typeof rule !== "object") throw new TypeError("Each reward rule must target a role or user.");
        const targetField = typeof rule.roleId === "string" ? "roleId" : "userId";
        const targetId = rule[targetField];
        const key = targetField + ":" + targetId;
        if (typeof targetId !== "string" || !/^\d{17,20}$/.test(targetId) || seen.has(key)) {
          throw new TypeError("Each reward rule needs a unique valid Discord role or user ID.");
        }
        seen.add(key);
        const coins = rule.coins ?? 0;
        const gems = rule.gems ?? 0;
        if (!Number.isSafeInteger(coins) || coins < 0 || coins > 100000 || !Number.isSafeInteger(gems) || gems < 0 || gems > 100000) {
          throw new RangeError("Role bonuses must be whole numbers between 0 and 100000.");
        }
        const voteLimit = rule.voteLimit;
        if (voteLimit !== undefined && (!Number.isSafeInteger(voteLimit) || voteLimit < 3 || voteLimit > 50)) {
          throw new RangeError("Reputation vote limits must be between 3 and 50 per day.");
        }
        if (coins === 0 && gems === 0 && voteLimit === undefined) {
          throw new TypeError("A reward rule must award coins, gems, or set a reputation vote limit.");
        }
        return { [targetField]: targetId, coins, gems, ...(voteLimit === undefined ? {} : { voteLimit }) };
      });
    } else if (field === "commandRolePermissions") {
      if (!Array.isArray(value) || value.length > 100) throw new TypeError("commandRolePermissions must be an array of up to 100 role rules.");
      const seen = new Set();
      data[field] = value.map((entry) => {
        if (!entry || typeof entry.roleId !== "string" || !/^\d{17,20}$/.test(entry.roleId) || seen.has(entry.roleId) || !Array.isArray(entry.commands)) throw new TypeError("Each command permission rule needs a unique valid role and command list.");
        seen.add(entry.roleId);
        const commands = [...new Set(entry.commands)];
        if (commands.some((name) => typeof name !== "string" || !/^[a-z0-9-]{1,32}$/.test(name))) throw new TypeError("Command permission names are invalid.");
        return { roleId: entry.roleId, commands };
      });
    } else if (field === "creatorBoostSettings") {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("creatorBoostSettings must be an object.");
      const reviewerRoleIds = [...new Set(value.reviewerRoleIds ?? [])];
      if (reviewerRoleIds.length > 25 || reviewerRoleIds.some((id) => typeof id !== "string" || !/^\d{17,20}$/.test(id))) throw new TypeError("Creator Boost reviewer roles must be valid Discord role IDs (up to 25).");
      for (const id of [value.applicationChannelId, value.showcaseChannelId]) if (id != null && (typeof id !== "string" || !/^\d{17,20}$/.test(id))) throw new TypeError("Creator Boost channel IDs must be valid Discord IDs.");
      if (typeof (value.enabled ?? true) !== "boolean") throw new TypeError("Creator Boost enabled must be true or false.");
      data[field] = { enabled: value.enabled ?? true, applicationChannelId: value.applicationChannelId ?? null, showcaseChannelId: value.showcaseChannelId ?? null, reviewerRoleIds };
    } else if (field === "introSettings") {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("introSettings must be an object.");
      const title = value.title ?? "Hey, I'm Avero.";
      const description = value.description ?? "Games, coins, collectibles. The good stuff.";
      const buttons = value.buttons ?? [];
      if (typeof title !== "string" || title.length > 80 || typeof description !== "string" || description.length > 1800) {
        throw new TypeError("Intro title must be 80 characters or fewer and description 1800 characters or fewer.");
      }
      if (!Array.isArray(buttons) || buttons.length > 2) throw new TypeError("Intro supports up to two link buttons.");
      const normalizedButtons = buttons.map((button) => {
        if (!button || typeof button.label !== "string" || button.label.trim().length < 1 || button.label.length > 80 ||
            typeof button.url !== "string" || button.url.length > 500) throw new TypeError("Each intro button needs a label and URL.");
        let parsed;
        try { parsed = new URL(button.url); } catch { throw new TypeError("Intro button URLs must be valid HTTPS links."); }
        if (parsed.protocol !== "https:") throw new TypeError("Intro button URLs must use HTTPS.");
        return { label: button.label.trim(), url: parsed.toString() };
      });
      data[field] = { title: title.trim(), description: description.trim(), buttons: normalizedButtons };
    } else if (field === "profileTheme") {
      if (!THEMES.has(value)) throw new TypeError("Choose a supported Avero profile theme.");
      data[field] = value;
    } else throw new TypeError("Unsupported guild setting: " + field + ".");
  }
  return data;
}
const SETTINGS_CACHE_TTL_MS = 60_000;
const settingsCaches = new WeakMap();

function getSettingsCache(prisma) {
  let cache = settingsCaches.get(prisma);
  if (!cache) {
    cache = new Map();
    settingsCaches.set(prisma, cache);
  }
  return cache;
}

export async function warmGuildSettingsCache(prisma, guildIds) {
  const uniqueGuildIds = [...new Set(guildIds)].filter((guildId) => typeof guildId === "string");
  await Promise.all(uniqueGuildIds.map((guildId) => getGuildSettings(prisma, guildId)));
  return uniqueGuildIds.length;
}

export async function getGuildSettings(prisma, guildId) {
  const key = requireGuildId(guildId);
  const cache = getSettingsCache(prisma);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const pending = cache.get(key + ":pending");
  if (pending) return pending;

  const request = (async () => {
    const existing = await prisma.guildSettings.findUnique({ where: { guildId: key } });
    if (existing) return existing;
    return prisma.guildSettings.upsert({
      where: { guildId: key },
      create: { guildId: key, ...DEFAULTS },
      update: {}
    });
  })().then((settings) => {
    cache.set(key, { value: settings, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
    return settings;
  }).finally(() => {
    if (cache.get(key + ":pending") === request) cache.delete(key + ":pending");
  });
  cache.set(key + ":pending", request);
  return request;
}
export async function updateGuildSettings(prisma, guildId, input) {
  const key = requireGuildId(guildId);
  const data = validateSettings(input);
  if (!Object.keys(data).length) throw new TypeError("No settings were supplied.");
  const current = await getGuildSettings(prisma, key);
  const nextMin = data.workMinReward ?? current.workMinReward;
  const nextMax = data.workMaxReward ?? current.workMaxReward;
  if (nextMin > nextMax) throw new RangeError("Work minimum reward cannot exceed the maximum.");
  const saved = await prisma.guildSettings.update({ where: { guildId: key }, data });
  getSettingsCache(prisma).set(key, { value: saved, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
  return saved;
}
export const GUILD_SETTINGS_DEFAULTS = DEFAULTS;
export const GUILD_PROFILE_THEMES = Object.freeze(["violet", "ocean", "sunset", "mint", "mono"]);