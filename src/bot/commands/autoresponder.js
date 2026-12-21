import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { buildAutoresponderPanel } from "../autoresponder/panel.js";

export const autoresponderCommand = Object.freeze({
  data: Object.freeze({
    name: "autoresponder",
    description: "Open the Avero autoresponder management panel.",
    default_member_permissions: String(PermissionFlagsBits.ManageGuild),
    dm_permission: false,
    options: [
      {
        type: 1,
        name: "panel",
        description: "Manage response rules, milestones, and activity in one panel."
      }
    ]
  }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Autoresponder requires a database client.");
    if (!interaction.guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({
        content: "📣 You need **Manage Server** to manage autoresponder settings.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }
    await interaction.deferReply({
      flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
    });
    await interaction.editReply(
      await buildAutoresponderPanel(prisma, interaction.guildId, interaction.guild?.name ?? "this server")
    );
  }
});
