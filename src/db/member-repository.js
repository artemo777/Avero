const GLOBAL_SCOPE_ID = "__avero_global__";

function requireIdentifier(value, name) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(name + " must be a non-empty string.");
  }
  return value.trim();
}

function memberWhere(guildId, userId) {
  requireIdentifier(guildId, "guildId");
  return {
    guildId_userId: {
      guildId: GLOBAL_SCOPE_ID,
      userId: requireIdentifier(userId, "userId")
    }
  };
}

export async function getMemberProfile(prisma, guildId, userId) {
  return prisma.memberProfile.findUnique({
    where: memberWhere(guildId, userId)
  });
}

export async function ensureMemberProfile(prisma, guildId, userId) {
  const key = memberWhere(guildId, userId).guildId_userId;
  return prisma.memberProfile.upsert({
    where: { guildId_userId: key },
    create: key,
    update: {}
  });
}

export async function equipProfileBadge(prisma, guildId, userId, itemId) {
  const key = memberWhere(guildId, userId).guildId_userId;
  if (typeof itemId !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(itemId)) {
    throw new TypeError("Badge item ID must be a simple lowercase identifier.");
  }
  if (!SHOWCASE_BADGES.has(itemId)) {
    throw new TypeError("That collectible cannot be showcased as a badge.");
  }
  return prisma.$transaction(async (tx) => {
    const owned = await tx.currencyPurchase.findUnique({
      where: { guildId_userId_itemId: { ...key, itemId } }
    });
    if (!owned) return { equipped: false, reason: "not_owned" };
    const current = await tx.memberProfile.findUnique({ where: { guildId_userId: key } });
    const showcased = Array.isArray(current?.profileShowcaseBadgeIds) && current.profileShowcaseBadgeIds.length
      ? current.profileShowcaseBadgeIds
      : (current?.equippedBadgeItemId ? [current.equippedBadgeItemId] : []);
    if (!showcased.includes(itemId) && showcased.length >= 5) {
      return { equipped: false, reason: "showcase_full" };
    }
    const profile = await tx.memberProfile.upsert({
      where: { guildId_userId: key },
      create: { ...key, equippedBadgeItemId: itemId, profileShowcaseBadgeIds: [itemId] },
      update: {
        equippedBadgeItemId: itemId,
        profileShowcaseBadgeIds: showcased.includes(itemId) ? showcased : [...showcased, itemId]
      }
    });
    return { equipped: true, profile };
  }, { isolationLevel: "Serializable" });
}

const PROFILE_FRAME_ITEM_IDS = new Set([
  "aurora_frame", "nebula_cape", "moonlit_token", "prism_crown", "pixel_cape",
  "cloud_specs", "comet_trail", "mossy_mug", "paper_crown", "blueprint_frame",
  "mono_frame", "chibi_frame", "cobalt_frame", "frost_frame", "ember_frame", "starlight_frame",
  "solar_flare_frame", "deepsea_frame", "circuit_pulse_frame", "rose_gold_frame",
  "obsidian_arch_frame", "auric_sigil_frame", "velvet_noir_frame", "celestial_gate_frame", "glacier_crown_frame", "verdant_relic_frame", "phantom_edge_frame", "ruby_dynasty_frame", "holographic_arc_frame", "titanium_crest_frame", "eclipse_circuit_frame", "opal_lattice_frame", "dragon_scale_frame", "stardust_reactor_frame", "royal_baroque_frame", "sapphire_vow_frame", "chrono_rift_frame", "mystic_bloom_frame", "voltage_crown_frame", "onyx_helix_frame", "copper_phoenix_frame", "moonstone_arch_frame", "crimson_oath_frame", "prismatic_tide_frame", "infinity_reign_frame"
]);

export async function equipProfileFrame(prisma, guildId, userId, itemId) {
  const key = memberWhere(guildId, userId).guildId_userId;
  if (!PROFILE_FRAME_ITEM_IDS.has(itemId)) throw new TypeError("That collectible cannot be used as a profile frame.");
  return prisma.$transaction(async (tx) => {
    const owned = await tx.currencyPurchase.findUnique({
      where: { guildId_userId_itemId: { ...key, itemId } }
    });
    if (!owned) return { equipped: false, reason: "not_owned" };
    const profile = await tx.memberProfile.upsert({
      where: { guildId_userId: key },
      create: { ...key, equippedFrameItemId: itemId },
      update: { equippedFrameItemId: itemId }
    });
    return { equipped: true, profile };
  }, { isolationLevel: "Serializable" });
}

export async function unequipProfileFrame(prisma, guildId, userId) {
  const key = memberWhere(guildId, userId).guildId_userId;
  const profile = await prisma.memberProfile.upsert({
    where: { guildId_userId: key },
    create: key,
    update: { equippedFrameItemId: null }
  });
  return { unequipped: true, profile };
}

export async function unequipProfileBadge(prisma, guildId, userId, itemId = null) {
  const key = memberWhere(guildId, userId).guildId_userId;
  return prisma.$transaction(async (tx) => {
    const current = await tx.memberProfile.findUnique({ where: { guildId_userId: key } });
    const showcased = Array.isArray(current?.profileShowcaseBadgeIds) && current.profileShowcaseBadgeIds.length
      ? current.profileShowcaseBadgeIds
      : (current?.equippedBadgeItemId ? [current.equippedBadgeItemId] : []);
    const remaining = itemId === null ? [] : showcased.filter((id) => id !== itemId);
    const profile = await tx.memberProfile.upsert({
      where: { guildId_userId: key },
      create: { ...key, equippedBadgeItemId: null, profileShowcaseBadgeIds: [] },
      update: {
        equippedBadgeItemId: itemId === null || current?.equippedBadgeItemId === itemId
          ? null
          : (showcased.includes(current?.equippedBadgeItemId) ? current.equippedBadgeItemId : (remaining[0] ?? null)),
        profileShowcaseBadgeIds: remaining
      }
    });
    return { unequipped: true, profile };
  }, { isolationLevel: "Serializable" });
}

const PROFILE_ACCENT_COLORS = new Set([0x8b7cff, 0x42d6c5, 0x65a9ff, 0xff9b70, 0xf078a8, 0xe5c45d, 0x9ba5b4, 0xffffff, 0x9b5de5, 0x00bbf9, 0x00f5d4, 0xf15bb5, 0xfee440, 0x70e000, 0xff6b6b, 0x4d96ff, 0xc77dff, 0xff8fab, 0x80ed99, 0xffb703, 0x3a86ff, 0xe0aaff, 0x90e0ef, 0xd4a373]);
const PROFILE_BANNERS = new Set(["midnight", "aurora", "sunset", "forest", "ocean", "graphite", "cobalt", "rose", "ember", "frost", "amethyst", "lagoon", "volcanic", "royal", "jade", "twilight", "glacier", "champagne"]);
const AVATAR_DECORATIONS = new Set(["halo_ring", "orbit_spark", "pixel_wings", "aurora_wings", "crystal_horns", "orbiting_moons", "flame_crown", "leaf_circlet", "starlit_veil", "mecha_halo", "butterfly_aura", "royal_aigrette", "frost_antlers", "solar_circlet", "void_orbit", "ribbon_bloom", "comet_horns", "seraph_feathers", "pixel_aureole", "tide_spirits", "amethyst_tiara", "ember_foxfire", "ivy_crown", "diamond_drift", "celestial_rings", "rose_petals", "thunder_aura", "ancient_relic"]);
const SHOWCASE_BADGES = new Set(["neon_badge","vault_badge","starlight_badge","avero_relic","star_pin","tiny_trophy","crystal_badge","golden_owl","starter_badge","paper_star","sleepy_cloud","professor_badge","night_owl_badge","first_victory_badge","daily_flame_badge","game_master_badge","grand_strategist_badge","collector_mark_badge","community_heart_badge","lucky_compass_badge","vaultbreaker_badge","career_artisan_badge","quest_complete_badge","veteran_crest_badge","festival_ticket_badge"]);

export async function updateProfileCustomization(prisma, guildId, userId, changes) {
  const key = memberWhere(guildId, userId).guildId_userId;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    throw new TypeError("Profile customization changes must be an object.");
  }
  return prisma.$transaction(async (tx) => {
  const data = {};
  if (Object.hasOwn(changes, "profileAccentColor")) {
    if (!PROFILE_ACCENT_COLORS.has(changes.profileAccentColor)) throw new RangeError("Choose an accent color from the Avero palette.");
    data.profileAccentColor = changes.profileAccentColor;
  }
  if (Object.hasOwn(changes, "profileBio")) {
    if (changes.profileBio !== null && (typeof changes.profileBio !== "string" || changes.profileBio.length > 120)) {
      throw new RangeError("Profile bio must be 120 characters or fewer.");
    }
    data.profileBio = changes.profileBio === null ? null : changes.profileBio.trim();
  }
  if (Object.hasOwn(changes, "profileBannerImage") || Object.hasOwn(changes, "profileBannerImageType")) {
    const image = Object.hasOwn(changes, "profileBannerImage") ? changes.profileBannerImage : undefined;
    const type = Object.hasOwn(changes, "profileBannerImageType") ? changes.profileBannerImageType : undefined;
    if (image === null) {
      data.profileBannerImage = null;
      data.profileBannerImageType = null;
    } else {
      if (!(image instanceof Uint8Array) || image.byteLength < 1 || image.byteLength > 5 * 1024 * 1024) {
        throw new RangeError("Profile banner images must be between 1 byte and 5 MB.");
      }
      if (!["image/png", "image/jpeg", "image/webp"].includes(type)) {
        throw new TypeError("Profile banners must be PNG, JPEG, or WebP images.");
      }
      data.profileBannerImage = Buffer.from(image);
      data.profileBannerImageType = type;
    }
  }
  if (Object.hasOwn(changes, "profileBanner")) {
    if (!PROFILE_BANNERS.has(changes.profileBanner)) throw new RangeError("Choose a supported Avero banner.");
    data.profileBanner = changes.profileBanner;
  }
  if (Object.hasOwn(changes, "equippedAvatarDecorationId")) {
    const itemId = changes.equippedAvatarDecorationId;
    if (itemId !== null && !AVATAR_DECORATIONS.has(itemId)) throw new RangeError("That avatar decoration is not available.");
    if (itemId !== null) {
      const owned = await tx.currencyPurchase.findUnique({ where: { guildId_userId_itemId: { ...key, itemId } } });
      if (!owned) return { updated: false, reason: "not_owned" };
    }
    data.equippedAvatarDecorationId = itemId;
  }
  if (Object.hasOwn(changes, "profileShowcaseBadgeIds")) {
    const ids = changes.profileShowcaseBadgeIds;
    if (!Array.isArray(ids) || ids.length > 5 || new Set(ids).size !== ids.length ||
        ids.some((id) => !SHOWCASE_BADGES.has(id))) {
      throw new RangeError("Choose up to five unique badges from your collection.");
    }
    for (const itemId of ids) {
      const owned = await tx.currencyPurchase.findUnique({ where: { guildId_userId_itemId: { ...key, itemId } } });
      if (!owned) return { updated: false, reason: "not_owned" };
    }
    data.profileShowcaseBadgeIds = ids;
    data.equippedBadgeItemId = ids[0] ?? null;
  }
  if (!Object.keys(data).length) throw new TypeError("No supported profile customization was provided.");
  const profile = await tx.memberProfile.upsert({
    where: { guildId_userId: key },
    create: { ...key, ...data },
    update: data
  });
  return { updated: true, profile };
  }, { isolationLevel: "Serializable" });
}
