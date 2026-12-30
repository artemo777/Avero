import { MessageFlags } from "discord.js";
import { answerAveroQuestion } from "../ai.js";
import { getFlaticonEmoji } from "../../../averoui/server-emojis.js";

export const aiCommand = Object.freeze({
  data: Object.freeze({
    name: "ai",
    description: "Ask Avero's AI assistant a question.",
    options: [{
      type: 1,
      name: "ask",
      description: "Ask a question and get a private AI response.",
      options: [{
        type: 3,
        name: "question",
        description: "What would you like help with?",
        required: true,
        min_length: 1,
        max_length: 1800
      }]
    }]
  }),

  async execute(interaction, { commands = [], prisma, aiAnswer = answerAveroQuestion } = {}) {
    const question = interaction.options.getString("question", true).trim();
    if (!question) {
      await interaction.reply({
        content: getFlaticonEmoji("atom", "✨") + " Add a question so I know what you'd like help with.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    // Acknowledge immediately; provider calls and optional memory retrieval can take time.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const answer = await aiAnswer({
      prompt: question,
      userId: interaction.user.id,
      guildId: interaction.guildId,
      commands,
      prisma
    });
    await interaction.editReply({
      content: getFlaticonEmoji("atom", "✨") + " " + String(answer).slice(0, 1900),
      allowedMentions: { parse: [] }
    });
  }
});
