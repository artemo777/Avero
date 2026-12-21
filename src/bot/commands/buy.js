import { MessageFlags } from "discord.js";
import { renderBuy } from "../game-ui.js";
import { purchaseCurrencyItem } from "../../db/currency-repository.js";
import { SHOP_ITEMS } from "../shop-catalog.js";

export const buyCommand = Object.freeze({
  data: Object.freeze({
    name: "buy",
    description: "Unlock a collectible with virtual coins or gems.",
    options: [{
      type: 3,
      name: "item",
      description: "Choose a shop item.",
      required: true,
      autocomplete: true
    }]
  }),
  async autocomplete(interaction) {
    const query = interaction.options.getFocused().trim().toLocaleLowerCase();
    const matches = SHOP_ITEMS.filter((item) => !item.hidden).filter((item) => {
      const searchable = [item.name, item.id, item.category, item.currency].join(" ").toLocaleLowerCase();
      return !query || searchable.includes(query);
    }).slice(0, 25);
    await interaction.respond(matches.map((item) => ({
      name: (item.name + " — " + item.price + " " + (item.currency === "gems" ? "gems" : "coins")).slice(0, 100),
      value: item.id
    })));
  },
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Buy command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Shop purchases are available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const item = SHOP_ITEMS.find((candidate) => candidate.id === interaction.options.getString("item", true));
    if (!item || item.hidden) {
      await interaction.reply({ content: item?.hidden ? "That legacy badge is retired and is no longer available for purchase." : "That item is not in the shop.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await purchaseCurrencyItem(prisma, interaction.guildId, interaction.user.id, item.id, item.price, { currency: item.currency ?? "coins" });
    await interaction.editReply(renderBuy(result, item, interaction.user.id));
  }
});
