import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, TextDisplayBuilder } from "discord.js";
import { createGamePanel, gamePayload } from "./game-ui.js";
import { buyPetItem, claimPetTask, equipPetItem, feedPet, getPet, getPetInventory, PET_ITEMS, playWithPet, restPet } from "../db/pet-repository.js";
import { PET_ANIMATION_FPS, PET_ANIMATION_FRAMES, renderAnimatedPetCard } from "../../averoui/pet-art.js";
import { discordTimestamp } from "../../averoui/index.js";

function id(userId, action, arg = "") {
  return ["avero", userId, action, arg].filter(Boolean).join("|");
}
function petPayload(panel, files = []) {
  // Replace the previous pet artwork attachment when the dashboard is edited.
  return { ...gamePayload(panel, files), attachments: [] };
}
function petButtons(userId) {
  return [
    [
      { customId: id(userId, "pet_feed"), label: "Feed", style: ButtonStyle.Success },
      { customId: id(userId, "pet_play"), label: "Play", style: ButtonStyle.Primary },
      { customId: id(userId, "pet_rest"), label: "Rest", style: ButtonStyle.Secondary },
      { customId: id(userId, "pet_walk"), label: "Walk", style: ButtonStyle.Secondary },
      { customId: id(userId, "pet_tasks"), label: "Daily task", style: ButtonStyle.Secondary }
    ],
    [
      { customId: id(userId, "pet_inventory"), label: "Wardrobe", style: ButtonStyle.Primary },
      { customId: id(userId, "pet_shop"), label: "Style shop", style: ButtonStyle.Secondary },
      { customId: id(userId, "pet_view"), label: "Refresh look", style: ButtonStyle.Secondary }
    ],
    [
      { customId: id(userId, "pet_emote", "pet"), label: "Pet", style: ButtonStyle.Success },
      { customId: id(userId, "pet_emote", "jump"), label: "Jump", style: ButtonStyle.Primary },
      { customId: id(userId, "pet_emote", "bark"), label: "Arf arf!", style: ButtonStyle.Secondary }
    ]
  ];
}
function statusText(pet) {
  const nextLevelXp = pet.level * 100;
  return "**" + pet.name + "** is level **" + pet.level + "** · " + pet.xp + "/" + nextLevelXp + " XP\n" +
    "Hunger **" + pet.hunger + "%** · Happiness **" + pet.happiness + "%** · Energy **" + pet.energy + "%**";
}
export async function renderPetDashboard(prisma, guildId, userId, notice = "", expression = "idle") {
  const pet = await getPet(prisma, guildId, userId);
  if (!pet) return petPayload(createGamePanel({
    title: "Meet your new companion",
    eyebrow: "AVERO PET CLUB",
    description: (notice ? notice + "\n\n" : "") + "Adopt a dog or cat with /pet adopt. Your companion has needs, levels up as you care for it, and can wear accessories you collect.",
    sections: ["**Getting started**\n/pet adopt · Choose a dog or cat and give it a name.\n/pet shop · Browse accessories."],
    footer: "ONE COMPANION PER MEMBER"
  }));
  const image = await renderAnimatedPetCard(pet, { frames: PET_ANIMATION_FRAMES, fps: PET_ANIMATION_FPS, action: expression });
  const filename = "avero-pet.gif";
  const container = new ContainerBuilder().setAccentColor(0x8b7cff);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    "-# AVERO / PET CLUB\n## " + pet.name + " · Pet dashboard" + (notice ? "\n\n" + notice : "")
  ));
  container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL("attachment://" + filename).setDescription(pet.name + " the " + pet.species.replaceAll("_", " "))
  ));
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    statusText(pet) + "\n-# Feed and play have cooldowns. Needs gently change over time."
  ));
  for (const buttonRow of petButtons(userId)) {
    const buttons = buttonRow.map((entry) =>
      new ButtonBuilder().setCustomId(entry.customId).setLabel(entry.label).setStyle(entry.style)
    );
    container.addActionRowComponents(new ActionRowBuilder().addComponents(buttons));
  }
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent("-# CARE • LEVEL UP • COLLECT ACCESSORIES"));
  return petPayload(container, [new AttachmentBuilder(image, { name: filename })]);
}
export async function renderPetShop(prisma, guildId, userId, notice = "") {
  const inventory = await getPetInventory(prisma, guildId, userId);
  const owned = new Set(inventory.map((entry) => entry.itemId));
  const sections = PET_ITEMS.map((item) => {
    return (owned.has(item.id) ? "✓ " : "") + "**" + item.name + "** · " + item.price + " coins\n" + item.description + (owned.has(item.id) ? "\n-# Already owned" : "");
  });
  const buttons = PET_ITEMS.filter((item) => !owned.has(item.id)).map((item) => ({
    customId: id(userId, "pet_buy", item.id), label: "Buy " + item.name, style: ButtonStyle.Primary
  }));
  buttons.push({ customId: id(userId, "pet_view"), label: "Back to pet", style: ButtonStyle.Secondary });
  return petPayload(createGamePanel({
    title: "Pet accessory shop",
    eyebrow: "AVERO PET CLUB / SHOP",
    description: (notice ? notice + "\n\n" : "") + "Accessories are cosmetic. Purchases use your global Avero coin balance.",
    sections,
    buttons,
    footer: "ACCESSORIES ARE PERMANENT UNLOCKS",
    separators: true
  }));
}
export async function renderPetInventory(prisma, guildId, userId, notice = "") {
  const [pet, inventory] = await Promise.all([getPet(prisma, guildId, userId), getPetInventory(prisma, guildId, userId)]);
  const equipped = new Set((Array.isArray(pet?.equippedItems) ? pet.equippedItems : []).map((entry) => entry.itemId));
  const sections = inventory.length ? inventory.map((entry) => {
    const item = PET_ITEMS.find((candidate) => candidate.id === entry.itemId);
    return (item ? "**" + item.name + "**" : entry.itemId) + (equipped.has(entry.itemId) ? " · Equipped" : "");
  }) : ["No accessories yet. Visit /pet shop to get started."];
  const buttons = inventory.filter((entry) => !equipped.has(entry.itemId)).slice(0, 4).map((entry) => {
    const item = PET_ITEMS.find((candidate) => candidate.id === entry.itemId);
    return { customId: id(userId, "pet_equip", entry.itemId), label: "Equip " + (item?.name ?? "item"), style: ButtonStyle.Primary };
  });
  buttons.push({ customId: id(userId, "pet_view"), label: "Back to pet", style: ButtonStyle.Secondary });
  return petPayload(createGamePanel({
    title: "Your pet accessories",
    eyebrow: "AVERO PET CLUB / INVENTORY",
    description: notice || "Equip an accessory to update your pet's illustrated look.",
    sections,
    buttons,
    footer: "YOUR COLLECTION",
    separators: true
  }));
}
export async function handlePetComponent(interaction, prisma) {
  const parts = interaction.customId.split("|");
  const userId = parts[1], action = parts[2], arg = parts[3] ?? "";
  if (!interaction.guildId || userId !== interaction.user.id || !action?.startsWith("pet_")) {
    await interaction.reply({ content: "That pet control is unavailable. Open /pet view to get a fresh dashboard.", ephemeral: true });
    return true;
  }
  await interaction.deferUpdate();
  let payload;
  if (action === "pet_emote") {
    const reactions = {
      pet: "You give your companion some love.",
      jump: "Look at that jump!",
      bark: "Your companion has something to say."
    };
    if (!Object.hasOwn(reactions, arg)) {
      payload = await renderPetDashboard(prisma, interaction.guildId, userId, "That reaction isn't available.");
    } else {
      payload = await renderPetDashboard(prisma, interaction.guildId, userId, reactions[arg], arg);
    }
  } else if (action === "pet_view") payload = await renderPetDashboard(prisma, interaction.guildId, userId);
  else if (action === "pet_feed" || action === "pet_play" || action === "pet_walk") {
    const result = action === "pet_feed"
      ? await feedPet(prisma, interaction.guildId, userId)
      : await playWithPet(prisma, interaction.guildId, userId);
    const notice = !result.ok
      ? result.reason === "no_pet" ? "Adopt a pet first with /pet adopt."
        : result.reason === "cooldown" ? "Your pet is ready again " + discordTimestamp(result.nextAt, "R") + "."
          : "Your pet is too tired to play right now. Let it rest."
      : (action === "pet_feed" ? "You fed " : action === "pet_walk" ? "You took " : "You played with ") + result.pet.name + " and earned **" + result.xpGained + " XP**." + (result.levelsGained ? " Level up! Your pet is now level **" + result.pet.level + "**." : "");
    payload = await renderPetDashboard(prisma, interaction.guildId, userId, notice);
  } else if (action === "pet_rest") {
    const result = await restPet(prisma, interaction.guildId, userId);
    payload = await renderPetDashboard(prisma, interaction.guildId, userId, result.ok ? result.pet.name + " had a nice rest and recovered energy." : "Adopt a pet first with /pet adopt.");
  } else if (action === "pet_tasks") {
    const result = await claimPetTask(prisma, interaction.guildId, userId);
    const notice = result.ok ? "Daily care task complete! You earned **" + result.reward + " coins**."
      : result.reason === "no_pet" ? "Adopt a pet first with /pet adopt."
        : result.reason === "claimed" ? "You've already claimed today's pet-care task."
          : "Feed and play with your pet today to complete the daily care task.";
    payload = await renderPetDashboard(prisma, interaction.guildId, userId, notice);
  } else if (action === "pet_shop") payload = await renderPetShop(prisma, interaction.guildId, userId);
  else if (action === "pet_inventory") payload = await renderPetInventory(prisma, interaction.guildId, userId);
  else if (action === "pet_buy") {
    const result = await buyPetItem(prisma, interaction.guildId, userId, arg);
    const notice = result.ok ? "Unlocked **" + result.item.name + "**! Find it in your pet inventory."
      : result.reason === "owned" ? "You already own that accessory."
        : "You don't have enough coins for that accessory.";
    payload = await renderPetShop(prisma, interaction.guildId, userId, notice);
  } else if (action === "pet_equip") {
    const result = await equipPetItem(prisma, interaction.guildId, userId, arg);
    payload = result.ok
      ? await renderPetDashboard(prisma, interaction.guildId, userId, "Equipped **" + result.item.name + "**. Your pet's look has been updated.")
      : await renderPetInventory(prisma, interaction.guildId, userId, "You need to own that accessory first.");
  } else return false;
  await interaction.editReply(payload);
  return true;
}
