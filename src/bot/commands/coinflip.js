import { MessageFlags } from "discord.js";
import { runCoinflip } from "../game-ui.js";

export const coinflipCommand = Object.freeze({
  data: Object.freeze({
    name: "coinflip",
    description: "Heads or tails? Free to play · wins can earn 25 coins every 10 min.",
    options: [{
      type: 3,
      name: "call",
      description: "Choose heads or tails.",
      required: true,
      choices: [{ name: "Heads", value: "heads" }, { name: "Tails", value: "tails" }]
    }]
  }),
  async execute(interaction, { prisma, settings, now = new Date(interaction.createdTimestamp ?? Date.now()) } = {}) {
    if (!interaction.guildId) {
      await interaction.reply({ content: "Coinflip is available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const call = interaction.options.getString("call", true);
    if (call !== "heads" && call !== "tails") {
      await interaction.reply({ content: "Choose heads or tails.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (!prisma) throw new Error("Coinflip requires a database client.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply(await runCoinflip(prisma, interaction.guildId, call, interaction.user.id, settings?.currencyEnabled !== false, now));
  }
});
