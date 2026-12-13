import test from "node:test";
import assert from "node:assert/strict";
import { equipProfileBadge, unequipProfileBadge } from "../src/db/member-repository.js";
import { renderItemDetails } from "../src/bot/game-ui.js";

function fakePrisma({ earned = [], profile = null } = {}) {
  let savedProfile = profile;
  const earnedIds = new Set(earned);
  const prisma = {
    $transaction: async (callback) => callback(prisma),
    memberTitle: {
      findUnique: async ({ where }) => earnedIds.has(where.guildId_userId_titleId.titleId)
        ? { titleId: where.guildId_userId_titleId.titleId, source: "achievement_badge" }
        : null
    },
    memberProfile: {
      findUnique: async () => savedProfile,
      upsert: async (args) => {
        savedProfile = { ...args.create, ...savedProfile, ...args.update };
        return savedProfile;
      }
    },
    get savedProfile() { return savedProfile; }
  };
  return prisma;
}

test("badge equip requires an earned achievement and saves the selected badge", async () => {
  const prisma = fakePrisma({ earned: ["badge_first_shift"] });
  assert.deepEqual(await equipProfileBadge(prisma, "guild-1", "user-1", "badge_regular"), { equipped: false, reason: "not_owned" });
  const result = await equipProfileBadge(prisma, "guild-1", "user-1", "badge_first_shift");
  assert.equal(result.equipped, true);
  assert.equal(result.profile.equippedBadgeItemId, "badge_first_shift");
  assert.deepEqual(result.profile.profileShowcaseBadgeIds, ["badge_first_shift"]);
});

test("legacy purchasable badge IDs are no longer eligible for profile showcases", async () => {
  const prisma = fakePrisma({ earned: ["neon_badge"] });
  await assert.rejects(equipProfileBadge(prisma, "guild-1", "user-1", "neon_badge"), /cannot be showcased as a badge/);
});

test("badge equip appends an earned badge without exceeding five", async () => {
  const existing = ["badge_first_shift", "badge_regular", "badge_duelist", "badge_first_find"];
  const prisma = fakePrisma({ earned: [...existing, "badge_champion"], profile: { profileShowcaseBadgeIds: existing } });
  const added = await equipProfileBadge(prisma, "guild-1", "user-1", "badge_champion");
  assert.equal(added.equipped, true);
  assert.deepEqual(added.profile.profileShowcaseBadgeIds, [...existing, "badge_champion"]);
  const full = fakePrisma({ earned: [...existing, "badge_champion", "badge_month_streak"], profile: { profileShowcaseBadgeIds: [...existing, "badge_champion"] } });
  assert.deepEqual(await equipProfileBadge(full, "guild-1", "user-1", "badge_month_streak"), { equipped: false, reason: "showcase_full" });
});

test("badge removal removes only the selected achievement badge", async () => {
  const prisma = fakePrisma({
    earned: ["badge_first_shift", "badge_regular"],
    profile: { equippedBadgeItemId: "badge_first_shift", profileShowcaseBadgeIds: ["badge_first_shift", "badge_regular"] }
  });
  const result = await unequipProfileBadge(prisma, "guild-1", "user-1", "badge_first_shift");
  assert.equal(result.unequipped, true);
  assert.deepEqual(result.profile.profileShowcaseBadgeIds, ["badge_regular"]);
  assert.equal(result.profile.equippedBadgeItemId, "badge_regular");
});

test("retired badge item details are archived and have no equip or purchase controls", async () => {
  const response = await renderItemDetails({
    currencyPurchase: { findMany: async () => [{ itemId: "neon_badge" }] },
    currencyAccount: { findUnique: async () => ({ balance: 100, gemBalance: 0 }) },
    memberProfile: { findUnique: async () => ({ profileShowcaseBadgeIds: ["neon_badge"] }) }
  }, "guild-1", "user-1", "neon_badge");
  const parts = response.components[0].toJSON().components;
  const text = parts.filter((component) => component.type === 10).map((component) => component.content).join("\\n");
  assert.match(text, /Legacy collectible archived/);
  const ids = parts.filter((component) => component.type === 1).flatMap((row) => row.components.map((button) => button.custom_id));
  assert.equal(ids.some((id) => id.includes("equip_badge") || id.includes("|buy|")), false);
});
