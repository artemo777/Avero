import { AttachmentBuilder, ButtonStyle } from "discord.js";
import { createGameSession } from "../../db/game-session-repository.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import { createPatternSequence, PATTERN_SYMBOLS, renderPatternCard } from "../pattern-forge.js";

export const patternCommand = Object.freeze({
  data: Object.freeze({
    name: "pattern",
    description: "Play Pattern Forge, a visual sequence-memory challenge."
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Pattern Forge requires a database client.");
    const sequence = createPatternSequence(3);
    const session = await createGameSession(prisma, interaction.guildId, interaction.user.id, "pattern_forge", {
      sequence,
      round: 1
    }, { expiresInMs: 120_000 });
    const filename = "pattern-forge.png";
    const buttons = PATTERN_SYMBOLS.map((symbol, choice) => ({
      label: symbol,
      customId: "avero|" + interaction.user.id + "|pattern_pick|" + session.id + ":" + choice,
      style: ButtonStyle.Primary
    }));
    const payload = gamePayload(createGamePanel({
      title: "Pattern Forge",
      eyebrow: "MEMORY CHALLENGE",
      description: "Study the symbols in order, then choose the missing final symbol. Each correct round adds another step. No currency or wagers.",
      sections: ["**Round 1** · Memorize the sequence, then pick what comes next."],
      sectionThumbnails: [filename],
      buttons,
      footer: "FREE PLAY • GLOBAL LEADERBOARD • 2-MINUTE ROUND"
    }), [new AttachmentBuilder(renderPatternCard(sequence, 1), { name: filename })]);
    await interaction.reply(payload);
  }
});
