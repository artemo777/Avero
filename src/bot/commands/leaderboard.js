import { MessageFlags } from "discord.js";
import { renderLeaderboardPage, LEADERBOARD_CATEGORIES } from "../leaderboards.js";

export const leaderboardCommand = Object.freeze({
  data: Object.freeze({
    name: "leaderboard",
    description: "See the top Avero members across five activity rankings.",
    options: [{
      type: 3,
      name: "category",
      description: "Choose which leaderboard to view.",
      required: false,
      choices: Object.entries(LEADERBOARD_CATEGORIES).map(([value, item]) => ({
        name: item.label,
        value
      }))
    }]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Leaderboard command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({
        content: "Leaderboards are available inside a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }
    const category = interaction.options.getString("category") ?? "money";
    await interaction.deferReply();
    await interaction.editReply(await renderLeaderboardPage(prisma, category, interaction.user.id, 0, interaction.client.user.displayAvatarURL({ size: 128 })));
  }
});
