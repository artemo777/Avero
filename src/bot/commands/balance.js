import { MessageFlags } from "discord.js";
import { renderBalance } from "../game-ui.js";

export const balanceCommand = Object.freeze({
  data: Object.freeze({
    name: "balance",
    description: "Check your coin balance."
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Balance command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Currency can only be used inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    // Balance lookup can involve a cold SQLite connection; acknowledge immediately.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply(await renderBalance(prisma, interaction.guildId, interaction.user.id));
  }
});
