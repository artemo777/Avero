import { MessageFlags } from "discord.js";
import { submitDailyVaultAttempt, getCurrencyPurchases } from "../../db/currency-repository.js";
import { renderVault, renderVaultChallenge } from "../game-ui.js";
import { createVaultChallenge } from "../vault-puzzle.js";
import { GUESS_REWARD, GUESS_REWARD_COOLDOWN_MS } from "../economy-rules.js";

export const vaultCommand = Object.freeze({
  data: Object.freeze({
    name: "vault",
    description: "Crack the daily three-digit code · one free attempt per UTC day.",
    options: [{
      type: 3,
      name: "code",
      description: "Enter the three digits from the daily clues.",
      required: false,
      min_length: 3,
      max_length: 3
    }]
  }),
  async execute(interaction, { prisma, settings, now = new Date(interaction.createdTimestamp ?? Date.now()) } = {}) {
    if (!interaction.guildId) {
      await interaction.reply({ content: "The Vault is available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const guess = interaction.options.getString("code");
    if (guess === null || guess === undefined) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const purchases = prisma ? await getCurrencyPurchases(prisma, interaction.guildId, interaction.user.id) : [];
      const hasNotebook = purchases.some((purchase) => purchase.itemId === "field_notebook");
      await interaction.editReply(renderVaultChallenge(createVaultChallenge(interaction.guildId, now), interaction.user.id, { hasNotebook, rewardsEnabled: settings?.currencyEnabled !== false }));
      return;
    }
    if (!prisma) throw new Error("Vault command requires a database client.");
    if (!/^\d{3}$/.test(guess)) {
      await interaction.reply({ content: "Enter exactly three digits (000–999).", flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const challenge = createVaultChallenge(interaction.guildId, now);
    const won = guess === challenge.code;
    const attempt = await submitDailyVaultAttempt(
      prisma,
      interaction.guildId,
      interaction.user.id,
      won ? "win" : "loss",
      GUESS_REWARD,
      { cooldownMs: GUESS_REWARD_COOLDOWN_MS, now, currencyEnabled: settings?.currencyEnabled !== false }
    );
    if (!attempt.submitted) {
      await interaction.editReply({
        content: "You have already submitted today's Vault code. The next puzzle is available at 00:00 UTC."
      });
      return;
    }

    await interaction.editReply(renderVault({
      guess,
      challenge,
      won,
      reward: attempt.reward,
      rewardsEnabled: settings?.currencyEnabled !== false,
      userId: interaction.user.id
    }));
  }
});
