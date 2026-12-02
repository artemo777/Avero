export const SHOP_CATEGORIES = Object.freeze([
  Object.freeze({ id: "all", label: "All items", description: "Browse every collectible in one list." }),
  Object.freeze({ id: "featured", label: "Weekly picks", description: "Three items selected for this week." }),
  Object.freeze({ id: "cosmetics", label: "Cosmetics", description: "Profile styles and visual customizations." }),
  Object.freeze({ id: "badges", label: "Badges", description: "Collectible profile badges." }),
  Object.freeze({ id: "tools", label: "Tools", description: "Gameplay utilities and collectible tools." }),
  Object.freeze({ id: "coins", label: "Coins Shop", description: "Items priced in virtual coins." }),
  Object.freeze({ id: "gems", label: "Gems Shop", description: "Premium-style virtual collectibles priced in earned gems." })
]);

export const SHOP_ITEMS = Object.freeze([
  Object.freeze({ id: "neon_badge", name: "Avero Enamel Pin", category: "badges", price: 150, currency: "coins", icon: "📍", rarity: "UNCOMMON", description: "A small metal pin with a violet enamel centre." }),
  Object.freeze({ id: "vault_badge", name: "Archive Key", category: "badges", price: 300, currency: "coins", icon: "🗝️", rarity: "RARE", description: "A brass key-shaped keepsake from the Avero archive." }),
  Object.freeze({ id: "starlight_badge", name: "Signal Badge", category: "badges", price: 500, currency: "coins", icon: "📡", rarity: "EPIC", description: "A brushed-metal badge with a violet enamel detail." }),
  Object.freeze({ id: "moonlit_token", name: "Avero Hoodie", category: "cosmetics", price: 750, currency: "coins", icon: "🧥", rarity: "EPIC", description: "A charcoal hoodie with a small Avero chest mark." }),
  Object.freeze({ id: "prism_crown", name: "Profile Frame", category: "cosmetics", price: 1000, currency: "coins", icon: "▣", rarity: "LEGENDARY", description: "A brushed-metal frame with a violet stone accent." }),
  Object.freeze({ id: "avero_relic", name: "Founders Medal", category: "badges", price: 1500, currency: "coins", icon: "🏅", rarity: "MYTHIC", description: "A solid metal medal from Avero's early days." }),
  Object.freeze({ id: "pixel_cape", name: "Pixel Cape", category: "cosmetics", price: 900, currency: "coins", icon: "🧥", rarity: "RARE", description: "A tiny cape for a very important pixel person." }),
  Object.freeze({ id: "cloud_specs", name: "Cloud Specs", category: "cosmetics", price: 650, currency: "coins", icon: "🕶️", rarity: "UNCOMMON", description: "The world looks 12% more dramatic through these." }),
  Object.freeze({ id: "star_pin", name: "Star Pin", category: "badges", price: 420, currency: "coins", icon: "🌟", rarity: "RARE", description: "A bright little mark for your Avero profile." }),
  Object.freeze({ id: "mossy_mug", name: "Mossy Mug", category: "cosmetics", price: 280, currency: "coins", icon: "🍵", rarity: "COMMON", description: "Tea, tiny leaves, and absolutely no deadlines." }),
  Object.freeze({ id: "paper_crown", name: "Paper Crown", category: "cosmetics", price: 180, currency: "coins", icon: "👑", rarity: "COMMON", description: "Royal status, questionable materials." }),
  Object.freeze({ id: "comet_trail", name: "Comet Trail", category: "cosmetics", price: 1250, currency: "coins", icon: "☄️", rarity: "EPIC", description: "A bright streak for your profile identity." }),
  Object.freeze({ id: "tiny_trophy", name: "Tiny Trophy", category: "badges", price: 1100, currency: "coins", icon: "🏆", rarity: "EPIC", description: "A very small award for a very big achievement." }),
  Object.freeze({ id: "halo_ring", name: "Halo Ring", category: "cosmetics", price: 520, currency: "coins", icon: "💫", rarity: "RARE", description: "A soft orbit of light for your avatar." }),
  Object.freeze({ id: "orbit_spark", name: "Orbit Sparks", category: "cosmetics", price: 780, currency: "coins", icon: "✨", rarity: "EPIC", description: "Tiny sparks orbit your profile portrait." }),
  Object.freeze({ id: "pixel_wings", name: "Pixel Wings", category: "cosmetics", price: 12, currency: "gems", icon: "🪽", rarity: "LEGENDARY", description: "A pixel-art flourish around your avatar." }),
  Object.freeze({ id: "library_card", name: "Library Card", category: "tools", price: 350, currency: "coins", icon: "📚", rarity: "COMMON", effect: "expanded_search", description: "Adds three bonus collectibles to every Scavenge search pool." }),
  Object.freeze({ id: "lucky_compass", name: "Lucky Compass", category: "tools", price: 850, currency: "coins", icon: "🧭", rarity: "RARE", effect: "find_chance", description: "Raises your Scavenge collectible-find chance from 12% to 18%." }),
  Object.freeze({ id: "repair_kit", name: "Repair Kit", category: "tools", price: 700, currency: "coins", icon: "🧰", rarity: "UNCOMMON", effect: "work_bonus", description: "Adds 5 coins to each completed career shift." }),
  Object.freeze({ id: "field_notebook", name: "Field Notebook", category: "tools", price: 500, currency: "coins", icon: "📓", rarity: "COMMON", effect: "vault_hint", description: "Reveals a bonus digit-sum hint when you open the daily Vault." }),
  Object.freeze({ id: "hourglass", name: "Pocket Hourglass", category: "tools", price: 1400, currency: "coins", icon: "⌛", rarity: "EPIC", effect: "work_cooldown", description: "Shortens your career-shift cooldown from 60 to 55 minutes." }),
  Object.freeze({ id: "aurora_frame", name: "Aurora Frame", category: "cosmetics", price: 8, currency: "gems", icon: "🌌", rarity: "EPIC", description: "An original Avero profile-frame collectible." }),
  Object.freeze({ id: "crystal_badge", name: "Crystal Scholar", category: "badges", price: 12, currency: "gems", icon: "💎", rarity: "LEGENDARY", description: "A luminous badge for dedicated collectors." }),
  Object.freeze({ id: "starlight_compass", name: "Starlight Compass", category: "tools", price: 10, currency: "gems", icon: "🧭", rarity: "EPIC", effect: "rare_find", description: "Improves the odds of finding higher-rarity collectibles while scavenging." }),
  Object.freeze({ id: "nebula_cape", name: "Nebula Cape", category: "cosmetics", price: 18, currency: "gems", icon: "🪐", rarity: "MYTHIC", description: "A rare cosmic look for your profile." }),
  Object.freeze({ id: "golden_owl", name: "Golden Owl", category: "badges", price: 25, currency: "gems", icon: "🦉", rarity: "MYTHIC", description: "A tiny symbol of Avero wisdom." }),
  Object.freeze({ id: "archive_key", name: "Archive Key", category: "tools", price: 6, currency: "gems", icon: "🗝️", rarity: "RARE", description: "A collectible key from the old server archive." }),
  Object.freeze({ id: "coin_pouch", name: "Coin Pouch", category: "coins", price: 250, currency: "coins", icon: "👛", rarity: "COMMON", description: "A compact coin-themed collectible." }),
  Object.freeze({ id: "mint_token", name: "Mint Token", category: "coins", price: 600, currency: "coins", icon: "🪙", rarity: "UNCOMMON", description: "A polished token for your collection." }),
  Object.freeze({ id: "starter_badge", name: "Tiny Trailblazer", category: "badges", price: 35, currency: "coins", icon: "🌱", rarity: "COMMON", description: "Your first little mark on the Avero map." }),
  Object.freeze({ id: "paper_star", name: "Paper Star", category: "badges", price: 60, currency: "coins", icon: "⭐", rarity: "COMMON", description: "Folded by hand. Shines anyway." }),
  Object.freeze({ id: "sleepy_cloud", name: "Sleepy Cloud", category: "badges", price: 90, currency: "coins", icon: "☁️", rarity: "COMMON", description: "A soft badge for low-energy legends." }),
  Object.freeze({ id: "blueprint_frame", name: "Blueprint Frame", category: "cosmetics", price: 120, currency: "coins", icon: "🧊", rarity: "COMMON", effect: "profile_frame", description: "A crisp blue double-line frame for your profile avatar." }),
  Object.freeze({ id: "mono_frame", name: "Mono Frame", category: "cosmetics", price: 160, currency: "coins", icon: "⬛", rarity: "COMMON", effect: "profile_frame", description: "A clean graphite frame with subtle corner marks." }),
  Object.freeze({ id: "chibi_frame", name: "Professor Chibi Frame", category: "cosmetics", price: 240, currency: "coins", icon: "🧑‍🏫", rarity: "UNCOMMON", effect: "profile_frame", description: "A playful mascot-inspired frame with tiny side stars." }),
  Object.freeze({ id: "cobalt_frame", name: "Cobalt Orbit Frame", category: "cosmetics", price: 420, currency: "coins", icon: "🔷", rarity: "RARE", effect: "profile_frame", description: "A blue orbital ring with bright accent nodes." }),
  Object.freeze({ id: "frost_frame", name: "Frostline Frame", category: "cosmetics", price: 580, currency: "coins", icon: "❄️", rarity: "RARE", effect: "profile_frame", description: "A cool silver-blue halo with frosted corners." }),
  Object.freeze({ id: "ember_frame", name: "Ember Frame", category: "cosmetics", price: 760, currency: "coins", icon: "🔥", rarity: "EPIC", effect: "profile_frame", description: "A warm ember ring with a soft outer glow." }),
  Object.freeze({ id: "starlight_frame", name: "Starlight Frame", category: "cosmetics", price: 950, currency: "coins", icon: "🌠", rarity: "EPIC", effect: "profile_frame", description: "A constellation orbit around your avatar." }),
  Object.freeze({ id: "solar_flare_frame", name: "Solar Flare Frame", category: "cosmetics", price: 1050, currency: "coins", icon: "☀️", rarity: "EPIC", effect: "profile_frame", description: "A warm solar ring with animated rays sweeping around your profile." }),
  Object.freeze({ id: "deepsea_frame", name: "Deepsea Frame", category: "cosmetics", price: 1250, currency: "coins", icon: "🌊", rarity: "EPIC", effect: "profile_frame", description: "Cool ocean-blue waves and drifting bubbles surround your profile." }),
  Object.freeze({ id: "circuit_pulse_frame", name: "Circuit Pulse Frame", category: "cosmetics", price: 1450, currency: "coins", icon: "⚡", rarity: "LEGENDARY", effect: "profile_frame", description: "Electric circuit paths light up around the edges of your profile." }),
  Object.freeze({ id: "rose_gold_frame", name: "Rose Gold Frame", category: "cosmetics", price: 1700, currency: "coins", icon: "🌹", rarity: "MYTHIC", effect: "profile_frame", description: "A polished rose-gold double frame with softly travelling sparkles." }),
  Object.freeze({ id: "professor_badge", name: "Professor's Assistant", category: "badges", price: 180, currency: "coins", icon: "🎓", rarity: "UNCOMMON", description: "An official-looking assistant badge. The Professor approves." }),
  Object.freeze({ id: "night_owl_badge", name: "Night Owl", category: "badges", price: 260, currency: "coins", icon: "🦉", rarity: "UNCOMMON", description: "For the ones who keep the late-night lights on." }),
]);


export function getWeeklyFeaturedItems(now = new Date()) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError("A valid date is required to select weekly shop items.");
  }
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const week = Math.floor(monday.getTime() / (7 * 24 * 60 * 60 * 1000));
  const offset = (week * 3) % SHOP_ITEMS.length;
  return Array.from({ length: Math.min(3, SHOP_ITEMS.length) }, (_, index) =>
    SHOP_ITEMS[(offset + index) % SHOP_ITEMS.length]
  );
}
