const GLOBAL_SCOPE_ID = "__avero_global__";
const MAX_STAT = 100;
export const PET_SPECIES = Object.freeze([
  { id: "dog", name: "Dog", description: "Loyal, playful and always ready for an adventure." },
  { id: "cat", name: "Cat", description: "Curious, clever and fond of a cozy nap." },
  { id: "fox", name: "Fox", description: "A clever woodland companion with a bright bushy tail." },
  { id: "wolf", name: "Wolf", description: "A loyal moonlit trailblazer." },
  { id: "rabbit", name: "Rabbit", description: "A gentle hopper with endless curiosity." },
  { id: "red_panda", name: "Red panda", description: "A fluffy climber with a playful spirit." },
  { id: "panda", name: "Panda", description: "A calm bamboo-loving friend." },
  { id: "bear", name: "Bear", description: "A cuddly forest giant." },
  { id: "raccoon", name: "Raccoon", description: "A clever night-time explorer." },
  { id: "deer", name: "Deer", description: "A graceful friend of the forest." },
  { id: "dragon", name: "Dragon", description: "A tiny legendary guardian with wings." },
  { id: "phoenix", name: "Phoenix", description: "A radiant bird with a fiery spirit." },
  { id: "unicorn", name: "Unicorn", description: "A magical companion with a shining horn." },
  { id: "gryphon", name: "Gryphon", description: "A brave fantasy guardian." },
  { id: "owl", name: "Owl", description: "A wise night-time companion." },
  { id: "penguin", name: "Penguin", description: "A cheerful explorer from icy shores." },
  { id: "turtle", name: "Turtle", description: "A steady friend who loves sunny naps." },
  { id: "frog", name: "Frog", description: "A bouncy little pond adventurer." },
  { id: "axolotl", name: "Axolotl", description: "A friendly aquatic wonder with feathery gills." },
  { id: "capybara", name: "Capybara", description: "The calmest companion around." },
  { id: "otter", name: "Otter", description: "A playful swimmer who loves little adventures." },
  { id: "lion", name: "Lion", description: "A tiny king with a mighty heart." },
  { id: "tiger", name: "Tiger", description: "A bold striped explorer." },
  { id: "winter_gremlin", name: "Winter gremlin", description: "A mischievous green holiday creature. An original Avero character." }
]);
export const PET_ITEMS = Object.freeze([
  { id: "blue_collar", name: "Blue collar", slot: "collar", price: 120, description: "A classic soft-blue collar." },
  { id: "rose_bow", name: "Rose bow", slot: "neck", price: 180, description: "A little rose-colored bow." },
  { id: "cozy_scarf", name: "Cozy scarf", slot: "neck", price: 260, description: "A warm knit scarf." },
  { id: "star_crown", name: "Star crown", slot: "head", price: 450, description: "A tiny crown with a star." },
  { id: "mint_hoodie", name: "Mint hoodie", slot: "body", price: 600, description: "A soft mint hoodie." },
  { id: "royal_cape", name: "Royal cape", slot: "body", price: 900, description: "A little cape for a very important pet." }
]);
function petKey(guildId, userId) {
  if (typeof guildId !== "string" || !guildId || typeof userId !== "string" || !userId) throw new TypeError("A server and member are required.");
  return { guildId: GLOBAL_SCOPE_ID, userId };
}
function clamp(value) { return Math.max(0, Math.min(MAX_STAT, value)); }
function applyDecay(pet, now = new Date()) {
  const elapsedHours = Math.max(0, (now.getTime() - new Date(pet.lastNeedsUpdateAt).getTime()) / 3_600_000);
  const steps = Math.floor(elapsedHours / 6);
  if (!steps) return pet;
  return {
    ...pet,
    hunger: clamp(pet.hunger - steps * 8),
    happiness: clamp(pet.happiness - steps * 6),
    energy: clamp(pet.energy + steps * 10),
    lastNeedsUpdateAt: new Date(new Date(pet.lastNeedsUpdateAt).getTime() + steps * 6 * 3_600_000)
  };
}
function withLevel(pet, xpGain) {
  let level = pet.level;
  let xp = pet.xp + xpGain;
  let levelsGained = 0;
  while (level < 100 && xp >= level * 100) {
    xp -= level * 100;
    level += 1;
    levelsGained += 1;
  }
  return { level, xp, levelsGained };
}
export async function getPet(prisma, guildId, userId, now = new Date()) {
  const key = petKey(guildId, userId);
  const pet = await prisma.pet.findUnique({ where: { guildId_userId: key } });
  if (!pet) return null;
  const decayed = applyDecay(pet, now);
  if (decayed.lastNeedsUpdateAt.getTime() !== new Date(pet.lastNeedsUpdateAt).getTime()) {
    await prisma.pet.update({ where: { id: pet.id }, data: {
      hunger: decayed.hunger, happiness: decayed.happiness, energy: decayed.energy,
      lastNeedsUpdateAt: decayed.lastNeedsUpdateAt
    }});
  }
  return decayed;
}
export async function adoptPet(prisma, guildId, userId, species, name) {
  const key = petKey(guildId, userId);
  if (!PET_SPECIES.some((entry) => entry.id === species)) throw new TypeError("Choose one of the available companion species.");
  const cleanName = String(name ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").replace(/@/g, "＠").trim();
  if (cleanName.length < 2 || cleanName.length > 18) throw new TypeError("Pet names must be 2–18 characters.");
  try {
    return await prisma.pet.create({ data: { ...key, species, name: cleanName } });
  } catch (error) {
    if (error?.code === "P2002") return null;
    throw error;
  }
}
async function carePet(prisma, guildId, userId, action, now = new Date()) {
  const key = petKey(guildId, userId);
  return prisma.$transaction(async (tx) => {
    const current = await tx.pet.findUnique({ where: { guildId_userId: key } });
    if (!current) return { ok: false, reason: "no_pet" };
    const pet = applyDecay(current, now);
    const cooldownMs = action === "feed" ? 3 * 3_600_000 : 2 * 3_600_000;
    const lastActionAt = action === "feed" ? pet.lastFedAt : pet.lastPlayedAt;
    if (lastActionAt && now.getTime() - new Date(lastActionAt).getTime() < cooldownMs) {
      return { ok: false, reason: "cooldown", nextAt: new Date(new Date(lastActionAt).getTime() + cooldownMs), pet };
    }
    if (action === "play" && pet.energy < 15) return { ok: false, reason: "tired", pet };
    const xp = withLevel(pet, action === "feed" ? 12 : 20);
    const cooldownField = action === "feed" ? "lastFedAt" : "lastPlayedAt";
    const cooldownWhere = lastActionAt
      ? { [cooldownField]: { lte: new Date(now.getTime() - cooldownMs) } }
      : { [cooldownField]: null };
    const updatedCount = await tx.pet.updateMany({
      where: { id: pet.id, ...cooldownWhere },
      data: {
        hunger: action === "feed" ? clamp(pet.hunger + 35) : pet.hunger,
        happiness: action === "play" ? clamp(pet.happiness + 30) : pet.happiness,
        energy: action === "play" ? clamp(pet.energy - 18) : pet.energy,
        level: xp.level, xp: xp.xp,
        lastNeedsUpdateAt: pet.lastNeedsUpdateAt,
        [cooldownField]: now
      }
    });
    if (!updatedCount.count) {
      const latest = await tx.pet.findUnique({ where: { id: pet.id } });
      const latestAt = latest?.[cooldownField] ?? now;
      return { ok: false, reason: "cooldown", nextAt: new Date(new Date(latestAt).getTime() + cooldownMs), pet: latest };
    }
    const updated = await tx.pet.findUnique({ where: { id: pet.id } });
    return { ok: true, pet: updated, levelsGained: xp.levelsGained, xpGained: action === "feed" ? 12 : 20 };
  });
}
export const feedPet = (prisma, guildId, userId, now) => carePet(prisma, guildId, userId, "feed", now);
export const playWithPet = (prisma, guildId, userId, now) => carePet(prisma, guildId, userId, "play", now);
export async function restPet(prisma, guildId, userId, now = new Date()) {
  const key = petKey(guildId, userId);
  return prisma.$transaction(async (tx) => {
    const current = await tx.pet.findUnique({ where: { guildId_userId: key } });
    if (!current) return { ok: false, reason: "no_pet" };
    const pet = applyDecay(current, now);
    const updated = await tx.pet.update({ where: { id: pet.id }, data: {
      energy: clamp(pet.energy + 28),
      happiness: clamp(pet.happiness + 4),
      lastNeedsUpdateAt: now
    }});
    return { ok: true, pet: updated };
  });
}
export async function getPetInventory(prisma, guildId, userId) {
  return prisma.petInventory.findMany({ where: petKey(guildId, userId), orderBy: { createdAt: "asc" } });
}
export async function buyPetItem(prisma, guildId, userId, itemId) {
  const key = petKey(guildId, userId);
  const item = PET_ITEMS.find((entry) => entry.id === itemId);
  if (!item) throw new TypeError("That pet accessory is not available.");
  try {
    return await prisma.$transaction(async (tx) => {
    const owned = await tx.petInventory.findUnique({ where: { guildId_userId_itemId: { ...key, itemId } } });
    if (owned) return { ok: false, reason: "owned" };
    await tx.currencyAccount.upsert({ where: { guildId_userId: key }, create: key, update: {} });
    const debit = await tx.currencyAccount.updateMany({ where: { ...key, balance: { gte: item.price } }, data: { balance: { decrement: item.price } } });
    if (!debit.count) return { ok: false, reason: "funds" };
    await tx.petInventory.create({ data: { ...key, itemId } });
    await tx.currencyTransaction.create({ data: { ...key, amount: -item.price, type: "pet_accessory", createdAt: new Date() } });
    return { ok: true, item, balance: (await tx.currencyAccount.findUnique({ where: { guildId_userId: key } })).balance };
    });
  } catch (error) {
    if (error?.code === "P2002") return { ok: false, reason: "owned" };
    throw error;
  }
}
export async function equipPetItem(prisma, guildId, userId, itemId) {
  const key = petKey(guildId, userId);
  const item = PET_ITEMS.find((entry) => entry.id === itemId);
  if (!item) throw new TypeError("That accessory is not available.");
  return prisma.$transaction(async (tx) => {
    const pet = await tx.pet.findUnique({ where: { guildId_userId: key } });
    if (!pet) return { ok: false, reason: "no_pet" };
    const owned = await tx.petInventory.findUnique({ where: { guildId_userId_itemId: { ...key, itemId } } });
    if (!owned) return { ok: false, reason: "not_owned" };
    const equipped = Array.isArray(pet.equippedItems) ? pet.equippedItems.filter((entry) => entry?.slot !== item.slot) : [];
    equipped.push({ slot: item.slot, itemId });
    const updated = await tx.pet.update({ where: { id: pet.id }, data: { equippedItems: equipped } });
    return { ok: true, pet: updated, item };
  });
}
export async function claimPetTask(prisma, guildId, userId, now = new Date()) {
  const key = petKey(guildId, userId);
  const taskDate = now.toISOString().slice(0, 10);
  try {
    return await prisma.$transaction(async (tx) => {
    const pet = await tx.pet.findUnique({ where: { guildId_userId: key } });
    if (!pet) return { ok: false, reason: "no_pet" };
    const midnight = new Date(taskDate + "T00:00:00.000Z");
    if (!pet.lastFedAt || new Date(pet.lastFedAt) < midnight || !pet.lastPlayedAt || new Date(pet.lastPlayedAt) < midnight) {
      return { ok: false, reason: "incomplete" };
    }
    const existing = await tx.petTaskClaim.findUnique({ where: { guildId_userId_taskId_taskDate: { ...key, taskId: "daily_care", taskDate } } });
    if (existing) return { ok: false, reason: "claimed" };
    await tx.petTaskClaim.create({ data: { ...key, taskId: "daily_care", taskDate, reward: 100 } });
    await tx.currencyAccount.upsert({ where: { guildId_userId: key }, create: key, update: {} });
    await tx.currencyAccount.update({ where: { guildId_userId: key }, data: { balance: { increment: 100 } } });
    await tx.currencyTransaction.create({ data: { ...key, amount: 100, type: "pet_daily_task", createdAt: now } });
    return { ok: true, reward: 100 };
    });
  } catch (error) {
    if (error?.code === "P2002") return { ok: false, reason: "claimed" };
    throw error;
  }
}
