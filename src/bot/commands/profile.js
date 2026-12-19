import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder,
  MediaGalleryItemBuilder, MessageFlags, ModalBuilder, SectionBuilder, StringSelectMenuBuilder,
  TextDisplayBuilder, TextInputBuilder, TextInputStyle, ThumbnailBuilder
} from "discord.js";
import { loadImage } from "@napi-rs/canvas";
import { renderRegisteredAsset } from "../../../averoui/render-asset.js";
import { renderProfileCard, renderAnimatedProfileCard, PROFILE_BANNERS } from "../../../averoui/profile-card.js";
import { getCurrencyAccount, getCurrencyPurchases, getCurrencyStats } from "../../db/currency-repository.js";
import { getMemberProfile, updateProfileCustomization } from "../../db/member-repository.js";
import { getMemberTitles } from "../../db/title-repository.js";
import { SHOP_ITEMS } from "../shop-catalog.js";
import { TITLE_CATALOG } from "../title-catalog.js";
import { getFlaticonEmoji } from "../../../averoui/server-emojis.js";
import { ACHIEVEMENT_BADGES, syncAchievementBadges } from "../achievement-badges.js";
import { buildCollectionSetProgress } from "../collection-sets.js";
import { showRawColorPickerModal, readRawModalValue } from "../discord-new-components.js";

export const PROFILE_ACCENTS = Object.freeze([
  0x8b7cff, 0x42d6c5, 0x65a9ff, 0xff9b70, 0xf078a8, 0xe5c45d, 0x9ba5b4, 0xffffff,
  0x9b5de5, 0x00bbf9, 0x00f5d4, 0xf15bb5, 0xfee440, 0x70e000, 0xff6b6b, 0x4d96ff,
  0xc77dff, 0xff8fab, 0x80ed99, 0xffb703, 0x3a86ff, 0xe0aaff, 0x90e0ef, 0xd4a373
]);
export const PROFILE_DECORATIONS = Object.freeze(["halo_ring", "orbit_spark", "pixel_wings", "aurora_wings", "crystal_horns", "orbiting_moons", "flame_crown", "leaf_circlet", "starlit_veil", "mecha_halo", "butterfly_aura", "royal_aigrette", "frost_antlers", "solar_circlet", "void_orbit", "ribbon_bloom", "comet_horns", "seraph_feathers", "pixel_aureole", "tide_spirits", "amethyst_tiara", "ember_foxfire", "ivy_crown", "diamond_drift", "celestial_rings", "rose_petals", "thunder_aura", "ancient_relic"]);
export const PROFILE_FRAME_IDS = Object.freeze([
  "aurora_frame", "nebula_cape", "moonlit_token", "prism_crown", "pixel_cape",
  "cloud_specs", "comet_trail", "mossy_mug", "paper_crown", "blueprint_frame",
  "mono_frame", "chibi_frame", "cobalt_frame", "frost_frame", "ember_frame", "starlight_frame",
  "solar_flare_frame", "deepsea_frame", "circuit_pulse_frame", "rose_gold_frame",
  "obsidian_arch_frame", "auric_sigil_frame", "velvet_noir_frame", "celestial_gate_frame", "glacier_crown_frame", "verdant_relic_frame", "phantom_edge_frame", "ruby_dynasty_frame", "holographic_arc_frame", "titanium_crest_frame", "eclipse_circuit_frame", "opal_lattice_frame", "dragon_scale_frame", "stardust_reactor_frame", "royal_baroque_frame", "sapphire_vow_frame", "chrono_rift_frame", "mystic_bloom_frame", "voltage_crown_frame", "onyx_helix_frame", "copper_phoenix_frame", "moonstone_arch_frame", "crimson_oath_frame", "prismatic_tide_frame", "infinity_reign_frame"
]);
const ACCENT_LABELS = new Map([
  [0x8b7cff, "Violet"], [0x42d6c5, "Mint"], [0x65a9ff, "Sky"],
  [0xff9b70, "Coral"], [0xf078a8, "Rose"], [0xe5c45d, "Gold"],
  [0x9ba5b4, "Silver"], [0xffffff, "White"],
  [0x9b5de5, "Amethyst"], [0x00bbf9, "Glacier"], [0x00f5d4, "Lagoon"], [0xf15bb5, "Orchid"],
  [0xfee440, "Citron"], [0x70e000, "Verdant"], [0xff6b6b, "Ruby"], [0x4d96ff, "Sapphire"],
  [0xc77dff, "Lilac"], [0xff8fab, "Blush"], [0x80ed99, "Jade"], [0xffb703, "Amber"],
  [0x3a86ff, "Azure"], [0xe0aaff, "Wisteria"], [0x90e0ef, "Ice"], [0xd4a373, "Bronze"]
]);
const PROFILE_DECORATION_NAMES = new Map(PROFILE_DECORATIONS.map((id) => [id, SHOP_ITEMS.find((item) => item.id === id)?.name ?? id]));
export const PROFILE_FRAME_NAMES = new Map(
  PROFILE_FRAME_IDS.map((id) => [id, SHOP_ITEMS.find((item) => item.id === id)?.name ?? id])
);

function profileSelect(userId, action, placeholder, options, { minValues = 1, maxValues = 1, disabled = false } = {}) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("avero|" + userId + "|" + action)
      .setPlaceholder(placeholder)
      .setMinValues(minValues)
      .setMaxValues(maxValues)
      .setDisabled(disabled)
      .addOptions(options)
  );
}

function ownedBadgeOptions(ownedBadges, selectedIds) {
  if (!ownedBadges.length) {
    return [{ label: "No badges owned yet", value: "none", description: "Unlock achievement milestones to add badges to your collection.", default: true }];
  }
  return ownedBadges.map((item) => ({
    label: item.name.slice(0, 100),
    value: item.id,
    description: item.description.slice(0, 100),
    default: selectedIds.includes(item.id)
  }));
}

export async function renderProfilePayload(prisma, guildId, target, viewerId = target.id, editable = target.id === viewerId, stylePage = 0) {
  const [account, purchases, profile, stats] = await Promise.all([
    getCurrencyAccount(prisma, guildId, target.id),
    getCurrencyPurchases(prisma, guildId, target.id),
    getMemberProfile(prisma, guildId, target.id),
    getCurrencyStats(prisma, guildId, target.id)
  ]);
  const owned = new Set(purchases.map((purchase) => purchase.itemId));
  const ownedItems = purchases.map((purchase) => SHOP_ITEMS.find((item) => item.id === purchase.itemId)).filter((item) => item && !item.hidden);
  const collectionSets = buildCollectionSetProgress([...owned]);
  const badgeMetrics = {
    ...stats,
    dailyStreak: account?.dailyStreak ?? 0,
    ownedCount: ownedItems.length,
    completedSets: collectionSets.filter((set) => set.complete).length
  };
  await syncAchievementBadges(prisma, target.id, badgeMetrics);
  const memberTitles = await getMemberTitles(prisma, guildId, target.id);
  const equippedTitle = TITLE_CATALOG.find((entry) => entry.id === profile?.equippedTitleId && memberTitles.some((ownedTitle) => ownedTitle.titleId === entry.id && ownedTitle.source !== "achievement_badge"));
  const equippedFrame = SHOP_ITEMS.find((item) => item.id === profile?.equippedFrameItemId && owned.has(item.id));
  const equippedDecoration = SHOP_ITEMS.find((item) => item.id === profile?.equippedAvatarDecorationId && owned.has(item.id));
  const unlockedBadgeIds = new Set(memberTitles.filter((entry) => entry.source === "achievement_badge").map((entry) => entry.titleId));
  const ownedBadges = ACHIEVEMENT_BADGES.filter((badge) => unlockedBadgeIds.has(badge.id))
    .map((badge) => ({ ...badge, iconIndex: ACHIEVEMENT_BADGES.findIndex((entry) => entry.id === badge.id) }));
  const selectedBadgeIds = Array.isArray(profile?.profileShowcaseBadgeIds) && profile.profileShowcaseBadgeIds.length
    ? profile.profileShowcaseBadgeIds
    : (profile?.equippedBadgeItemId ? [profile.equippedBadgeItemId] : []);
  const badges = selectedBadgeIds.map((id) => ownedBadges.find((item) => item.id === id)).filter(Boolean).slice(0, 5);
  const accent = profile?.profileAccentColor ?? PROFILE_ACCENTS[0];
  const banner = PROFILE_BANNERS.includes(profile?.profileBanner) ? profile.profileBanner : "midnight";
  const cardOptions = {
    username: target.globalName ?? target.username,
    avatarUrl: target.displayAvatarURL({ extension: "png", size: 256 }),
    title: equippedTitle?.name ?? null,
    bio: profile?.profileBio ?? null,
    accentColor: accent,
    banner,
    bannerImage: profile?.profileBannerImage ?? null,
    frame: equippedFrame?.id ?? null,
    avatarDecoration: equippedDecoration?.id ?? null,
    badges,
    coins: account?.balance ?? 0,
    collectionCount: ownedItems.length,
    gamesPlayed: stats.gamesPlayed,
    dailyStreak: account?.dailyStreak ?? 0,
    showIdentity: true,
    showBadges: false
  };
  const hasAnimatedCosmetic = Boolean((equippedFrame && equippedFrame.animated !== false) || (equippedDecoration && equippedDecoration.animated !== false));
  const card = hasAnimatedCosmetic ? await renderAnimatedProfileCard(cardOptions) : await renderProfileCard(cardOptions);
  const cardFilename = hasAnimatedCosmetic ? "profile-card.gif" : "profile-card.png";
  const container = new ContainerBuilder().setAccentColor(accent);
  const badgeMedalIcons = { COMMON: "🏅", UNCOMMON: "🏅", RARE: "🏅", EPIC: "🏆", LEGENDARY: "🏆", MYTHIC: "🏆" };
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    "-# AVERO / MEMBER PROFILE\n## " + getFlaticonEmoji("identity-card", "▣") + " <@" + target.id + ">" +
    (equippedTitle ? "\n**✦ " + equippedTitle.name + " ✦**" : "\n-# No title equipped") +
    (badges.length ? "\n" + badges.map((item) => item.emoji).join("  ") + "  -# " + badges.length + "/5 showcased" : "\n-# Unlock achievement badges to build your showcase.") +
    "\n-# Your Avero identity at a glance."
  ));
  container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL("attachment://" + cardFilename).setDescription("Avero member profile card")
  ));
  if (editable) container.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    "**Title** · " + (equippedTitle?.name ?? "None"),
    "**Frame** · " + (equippedFrame?.name ?? "Default"),
    "**Avatar decoration** · " + (equippedDecoration?.name ?? "None"),
    "**Accent** · " + (ACCENT_LABELS.get(accent) ?? "Custom"),
    "**Banner** · " + (profile?.profileBannerImage ? "Custom upload" : banner[0].toUpperCase() + banner.slice(1)),
    "**Badge showcase** · " + (badges.length ? badges.map((item) => item.name).join(" · ") : "None"),
    "-# " + stats.gamesPlayed + " games played · " + (account?.dailyStreak ?? 0) + " day daily streak"
  ].join("\n")));

  if (editable) {
    const accentOptions = PROFILE_ACCENTS.map((color) => ({
      label: ACCENT_LABELS.get(color),
      value: String(color),
      default: color === accent
    }));
    const bannerOptions = PROFILE_BANNERS.map((name) => ({
      label: name[0].toUpperCase() + name.slice(1),
      value: name,
      description: name === "midnight" ? "Avero's original dark theme." : "Use the " + name + " gradient.",
      default: !profile?.profileBannerImage && name === banner
    }));
    const ownedStyles = [
      ...PROFILE_FRAME_IDS.filter((id) => owned.has(id)).map((id) => ({ id, kind: "frame", name: PROFILE_FRAME_NAMES.get(id) })),
      ...PROFILE_DECORATIONS.filter((id) => owned.has(id)).map((id) => ({ id, kind: "deco", name: PROFILE_DECORATION_NAMES.get(id) }))
    ];
    const stylePageSize = 21;
    const stylePageCount = Math.max(1, Math.ceil(ownedStyles.length / stylePageSize));
    const currentStylePage = Math.min(stylePageCount - 1, Math.max(0, Number.isInteger(stylePage) ? stylePage : 0));
    const pageStyles = ownedStyles.slice(currentStylePage * stylePageSize, (currentStylePage + 1) * stylePageSize);
    const styleOptions = [
      { label: "Remove frame", value: "frame:none", description: "Use the default accent outline." },
      { label: "Remove avatar decoration", value: "deco:none", description: "Remove the decoration around your avatar." },
      ...(currentStylePage > 0 ? [{ label: "← Previous style page", value: "page:" + (currentStylePage - 1), description: "Browse the previous group of cosmetics." }] : []),
      ...pageStyles.map((item) => ({
        label: String(item.name).slice(0, 100),
        value: item.kind + ":" + item.id,
        description: item.kind === "frame" ? "Equip this owned profile frame." : "Equip this owned avatar decoration."
      })),
      ...(currentStylePage < stylePageCount - 1 ? [{ label: "More styles →", value: "page:" + (currentStylePage + 1), description: "Browse more frames and avatar decorations." }] : [])
    ];
    const titleOptions = [
      { label: "No title", value: "none", description: "Remove the title from your profile card.", default: !equippedTitle },
      ...memberTitles.map((entry) => TITLE_CATALOG.find((title) => title.id === entry.titleId)).filter(Boolean).slice(0, 24).map((title) => ({
        label: title.name.slice(0, 100), value: title.id, description: title.description.slice(0, 100),
        default: equippedTitle?.id === title.id
      }))
    ];
    const badgeOptions = ownedBadgeOptions(ownedBadges, selectedBadgeIds);
    container.addActionRowComponents(
      profileSelect(viewerId, "profile_accent_select", "01 · Accent palette — " + (ACCENT_LABELS.get(accent) ?? "Custom"), accentOptions),
      profileSelect(viewerId, "profile_banner_select", "02 · Card background — " + (profile?.profileBannerImage ? "Custom upload" : banner), bannerOptions),
      profileSelect(viewerId, "profile_style_select", "03 · Frames & avatar decor — page " + (currentStylePage + 1) + "/" + stylePageCount, styleOptions),
      profileSelect(viewerId, "profile_title_select", "04 · Profile title", titleOptions),
      profileSelect(viewerId, "profile_badges_select", "05 · Badge showcase — choose up to 5", badgeOptions,
        ownedBadges.length ? { minValues: 0, maxValues: Math.min(5, ownedBadges.length) } : { minValues: 1, maxValues: 1, disabled: true })
    );
    container.addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("avero|" + viewerId + "|profile_accent_custom")
        .setLabel("Choose custom accent")
        .setStyle(ButtonStyle.Secondary)
    ));
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
      "**PROFILE STUDIO** · Changes apply instantly\nChoose an accent, background, owned frame/decor, title, and up to five unlocked achievement badges.\n-# To upload a banner or update your bio, use `/profile-edit` and fill in the **banner** or **bio** option."
    ));
  }
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    files: [new AttachmentBuilder(card, { name: cardFilename })],
    allowedMentions: { parse: [] }
  };
}

function detectProfileImageContentType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export async function downloadProfileBanner(attachment) {
  if (!attachment || typeof attachment.url !== "string") throw new TypeError("Attach a PNG, JPEG, or WebP image to upload as your profile banner.");
  const declaredType = String(attachment.contentType ?? "").split(";")[0].toLowerCase();
  if (!["image/png", "image/jpeg", "image/webp"].includes(declaredType) || attachment.size > 5 * 1024 * 1024) {
    throw new RangeError("Profile banners must be PNG, JPEG, or WebP images no larger than 5 MB.");
  }
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) {
    throw new TypeError("Only images uploaded directly to Discord can be used as profile banners.");
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Discord could not provide that uploaded image.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 1 || bytes.length > 5 * 1024 * 1024) throw new RangeError("Profile banner images must be no larger than 5 MB.");
  const contentType = detectProfileImageContentType(bytes);
  if (!contentType || contentType !== declaredType) {
    throw new TypeError("The uploaded image contents must match its declared PNG, JPEG, or WebP format.");
  }
  const image = await loadImage(bytes);
  if (image.width < 320 || image.height < 160 || image.width > 4096 || image.height > 4096) {
    throw new RangeError("Profile banners must be between 320×160 and 4096×4096 pixels.");
  }
  return { bytes, contentType };
}

export const profileCommand = Object.freeze({
  data: Object.freeze({
    name: "profile",
    description: "View an Avero member profile.",
    options: [{ type: 6, name: "member", description: "Member profile to view.", required: false }]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Profile command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Profiles are available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const target = interaction.options.getUser("member") ?? interaction.user;
    // A profile render includes several database reads and image encoding. Acknowledge
    // immediately so Discord does not expire the interaction while that work runs.
    await interaction.deferReply({ flags: MessageFlags.IsComponentsV2 });
    const payload = await renderProfilePayload(prisma, interaction.guildId, target, interaction.user.id, false);
    await interaction.editReply(payload);
  }
});

export const profileEditCommand = Object.freeze({
  data: Object.freeze({
    name: "profile-edit",
    description: "Customize your Avero profile card.",
    options: [
      { type: 6, name: "member", description: "Member profile to view.", required: false },
      { type: 11, name: "banner", description: "Upload a PNG, JPEG, or WebP custom profile banner (max 5 MB).", required: false },
      { type: 3, name: "bio", description: "Set your profile bio (120 characters max). Use clear to remove it.", required: false, max_length: 120 }
    ]
  }),
  async execute(interaction, { prisma, settings } = {}) {
    if (!prisma) throw new Error("Profile command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Profiles are available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const target = interaction.options.getUser("member") ?? interaction.user;
    const upload = interaction.options.getAttachment?.("banner") ?? null;
    const bio = interaction.options.getString?.("bio") ?? null;
    if ((upload || bio !== null) && settings?.currencyEnabled === false) {
      await interaction.reply({ content: "Currency is paused by this server's admins. Profile customization is unavailable right now.", flags: MessageFlags.Ephemeral });
      return;
    }
    if ((upload || bio !== null) && target.id !== interaction.user.id) {
      await interaction.reply({ content: "You can only upload a banner to your own profile.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply();
    if (bio !== null) {
      await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileBio: bio.trim().toLowerCase() === "clear" ? null : bio.trim() || null });
    }
    if (upload) {
      try {
        const { bytes, contentType } = await downloadProfileBanner(upload);
        const result = await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, {
          profileBannerImage: bytes,
          profileBannerImageType: contentType
        });
        if (!result.updated) throw new Error("The custom banner could not be saved.");
      } catch (error) {
        await interaction.editReply({ content: error instanceof TypeError || error instanceof RangeError ? error.message : "Avero couldn't save that banner. Please try another image." });
        return;
      }
    }
    await interaction.editReply(await renderProfilePayload(prisma, interaction.guildId, target, interaction.user.id, target.id === interaction.user.id));
  }
});

export function showProfileBioModal(interaction) {
  const input = new TextInputBuilder()
    .setCustomId("bio")
    .setLabel("Profile bio")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(120)
    .setPlaceholder("A short line about you (120 characters max).");
  const modal = new ModalBuilder()
    .setCustomId("avero-profile-bio|" + interaction.user.id)
    .setTitle("Customize your profile bio")
    .addComponents(new ActionRowBuilder().addComponents(input));
  return interaction.showModal(modal);
}

export async function handleProfileBioModal(interaction, prisma, settings = {}) {
  const [, ownerId] = interaction.customId.split("|");
  if (ownerId !== interaction.user.id) {
    await interaction.reply({ content: "That profile editor belongs to another member.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (settings.currencyEnabled === false) {
    await interaction.reply({ content: "Currency is paused by this server's admins. Profile customization is unavailable right now.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const bio = interaction.fields.getTextInputValue("bio");
  await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileBio: bio.trim() || null });
  const payload = await renderProfilePayload(prisma, interaction.guildId, interaction.user);
  await interaction.update({ components: payload.components, files: payload.files, attachments: [] });
  return true;
}

export async function showProfileAccentModal(interaction, prisma) {
  const [, ownerId] = interaction.customId.split("|");
  if (ownerId !== interaction.user.id) {
    await interaction.reply({ content: "That profile editor belongs to another member.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const profile = await getMemberProfile(prisma, interaction.guildId, interaction.user.id);
  await showRawColorPickerModal(interaction, {
    customId: "avero-profile-accent|" + interaction.user.id,
    title: "Choose profile accent",
    label: "Profile accent",
    description: "Pick any solid RGB color for your profile card.",
    color: profile?.profileAccentColor ?? PROFILE_ACCENTS[0]
  });
  return true;
}

export async function handleProfileAccentModal(interaction, prisma, settings = {}) {
  const [, ownerId] = interaction.customId.split("|");
  if (ownerId !== interaction.user.id) {
    await interaction.reply({ content: "That profile editor belongs to another member.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (settings.currencyEnabled === false) {
    await interaction.reply({ content: "Profile customization is paused by this server's admins.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const value = readRawModalValue(interaction, "accent_color");
  const color = Number(value);
  if (!Number.isInteger(color) || color < 0 || color > 0xffffff) {
    await interaction.reply({ content: "Discord didn't return a valid color. Please open the picker and try again.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await updateProfileCustomization(prisma, interaction.guildId, interaction.user.id, { profileAccentColor: color });
  await interaction.reply({ content: "Your custom profile accent has been saved. Run /profile to see the updated card.", flags: MessageFlags.Ephemeral });
  return true;
}
