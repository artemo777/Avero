const DEFAULTS = Object.freeze({
  gamesEnabled: true, currencyEnabled: true, dailyReward: 100,
  workMinReward: 60, workMaxReward: 120,
  boosterRoleId: null, funderRoleId: null, voterRoleId: null, roleBonusRules: [],
  profileName: null, profileBio: null, profileTheme: "violet"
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
      if (!Array.isArray(value) || value.length > 50) throw new TypeError("roleBonusRules must be an array of up to 50 role bonuses.");
      const seen = new Set();
      data[field] = value.map((rule) => {
        if (!rule || typeof rule !== "object" || typeof rule.roleId !== "string" || !/^\d{17,20}$/.test(rule.roleId) || seen.has(rule.roleId)) throw new TypeError("Each role bonus needs a unique valid Discord role ID.");
        seen.add(rule.roleId);
        for (const currency of ["coins", "gems"]) if (!Number.isSafeInteger(rule[currency]) || rule[currency] < 0 || rule[currency] > 100000) throw new RangeError("Role bonuses must be between 0 and 100000.");
        if (rule.coins === 0 && rule.gems === 0) throw new TypeError("A role bonus must award coins, gems, or both.");
        return { roleId: rule.roleId, coins: rule.coins, gems: rule.gems };
      });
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