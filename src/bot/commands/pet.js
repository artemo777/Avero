import { MessageFlags } from "discord.js";
import { adoptPet, equipPetItem, feedPet, getPet, PET_ITEMS, PET_SPECIES, playWithPet, claimPetTask } from "../../db/pet-repository.js";
import { renderPetDashboard, renderPetInventory, renderPetShop } from "../pet-ui.js";

const itemChoices = PET_ITEMS.map((item) => ({ name: item.name, value: item.id }));
const speciesChoices = PET_SPECIES.map((species) => ({ name: species.name, value: species.id }));
export const petCommand = Object.freeze({
  data: Object.freeze({
    name: "pet",
    description: "Adopt a companion, care for it, and collect accessories.",
    options: [
      { type: 1, name: "view", description: "Open your illustrated pet dashboard." },
      { type: 1, name: "adopt", description: "Adopt your first companion.", options: [
        { type: 3, name: "species", description: "Choose your companion species.", required: true, choices: speciesChoices },
        { type: 3, name: "name", description: "Give your pet a name.", required: true }
      ]},
      { type: 1, name: "feed", description: "Feed your companion." },
      { type: 1, name: "play", description: "Play with your companion." },
      { type: 1, name: "shop", description: "Browse pet accessories." },
      { type: 1, name: "inventory", description: "View and equip your accessories." },
      { type: 1, name: "equip", description: "Equip an accessory you own.", options: [
        { type: 3, name: "item", description: "Accessory to equip.", required: true, choices: itemChoices }
      ]},
      { type: 1, name: "tasks", description: "Claim your daily pet-care task." }
    ]
  }),
  async execute(interaction, { prisma, now = new Date(interaction.createdTimestamp ?? Date.now()) } = {}) {
    if (!prisma) throw new Error("Pet command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Avero pets are available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (!interaction.deferred && !interaction.replied) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const action = interaction.options.getSubcommand();
    let payload;
    if (action === "adopt") {
      const pet = await adoptPet(prisma, interaction.guildId, interaction.user.id,
        interaction.options.getString("species", true), interaction.options.getString("name", true));
      payload = await renderPetDashboard(prisma, interaction.guildId, interaction.user.id,
        pet ? "Welcome home, **" + pet.name + "**! Your companion is ready." : "You already have a companion. Each member can adopt one pet.");
    } else if (action === "view") payload = await renderPetDashboard(prisma, interaction.guildId, interaction.user.id);
    else if (action === "shop") payload = await renderPetShop(prisma, interaction.guildId, interaction.user.id);
    else if (action === "inventory") payload = await renderPetInventory(prisma, interaction.guildId, interaction.user.id);
    else if (action === "equip") {
      const result = await equipPetItem(prisma, interaction.guildId, interaction.user.id, interaction.options.getString("item", true));
      payload = await renderPetDashboard(prisma, interaction.guildId, interaction.user.id,
        result.ok ? "Equipped **" + result.item.name + "**. Your pet's look has been updated."
          : result.reason === "no_pet" ? "Adopt a pet first with /pet adopt."
            : "You need to own that accessory first. Visit /pet shop.");
    } else if (action === "feed" || action === "play") {
      const result = action === "feed"
        ? await feedPet(prisma, interaction.guildId, interaction.user.id, now)
        : await playWithPet(prisma, interaction.guildId, interaction.user.id, now);
      const notice = result.ok
        ? (action === "feed" ? "You fed " : "You played with ") + result.pet.name + " and earned **" + result.xpGained + " XP**." + (result.levelsGained ? " Level up! Your pet is now level **" + result.pet.level + "**." : "")
        : result.reason === "no_pet" ? "Adopt a pet first with /pet adopt."
          : result.reason === "cooldown" ? "Your pet is ready again " + "<t:" + Math.floor(result.nextAt.getTime() / 1000) + ":R>."
            : "Your pet is too tired to play right now. Let it rest.";
      payload = await renderPetDashboard(prisma, interaction.guildId, interaction.user.id, notice);
    } else if (action === "tasks") {
      const result = await claimPetTask(prisma, interaction.guildId, interaction.user.id, now);
      const notice = result.ok ? "Daily care task complete! You earned **" + result.reward + " coins**."
        : result.reason === "no_pet" ? "Adopt a pet first with /pet adopt."
          : result.reason === "claimed" ? "You've already claimed today's pet-care task."
            : "Feed and play with your pet today to complete the daily care task.";
      payload = await renderPetDashboard(prisma, interaction.guildId, interaction.user.id, notice);
    }
    if (payload) await interaction.editReply(payload);
  }
});
