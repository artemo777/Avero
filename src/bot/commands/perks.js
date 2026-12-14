import { MessageFlags } from "discord.js";
import { createGamePanel, gamePayload } from "../game-ui.js";
import { getGuildSettings } from "../../db/guild-settings-repository.js";
import { getRolePerk } from "../role-perks.js";
import { getServerEmoji, getFlaticonEmoji } from "../../../averoui/server-emojis.js";

export const perksCommand = Object.freeze({
  data: Object.freeze({ name: "perks", description: "See which role perks are active for you." }),
  async execute(interaction, { prisma } = {}) {
    if (!prisma) throw new Error("Perks command requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Role perks are available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const perk = getRolePerk(settings, interaction.member);
    const customBonuses = (Array.isArray(settings.roleBonusRules) ? settings.roleBonusRules : [])
      .filter((rule) => rule.roleId && (rule.coins > 0 || rule.gems > 0))
      .map((rule) => "<@&" + rule.roleId + "> · +" + rule.coins.toLocaleString("en-US") + " coins · +" + rule.gems.toLocaleString("en-US") + " gems");
    const configured = [
      ...customBonuses,
      settings.boosterRoleId ? getFlaticonEmoji("star", getServerEmoji("vip", "↗")) + " **Booster** · +10 daily coins (legacy)" : null,
      settings.funderRoleId ? getFlaticonEmoji("sparkle-cluster", getServerEmoji("reward-sparkle", "✦")) + " **Funder** · +15 daily coins (legacy)" : null,
      settings.voterRoleId ? getFlaticonEmoji("thumbs-up", getServerEmoji("success", "▣")) + " **Voter** · +10 daily coins (legacy)" : null
    ].filter(Boolean);
    const activeDescription = perk.id === "member"
      ? "No role reward bonus is active right now."
      : perk.id.startsWith("custom:")
        ? "**Configured role bonus active** · +" + perk.coins.toLocaleString("en-US") + " coins and +" + perk.gems.toLocaleString("en-US") + " gems on your daily claim."
        : "**" + perk.flair + "** is active · +" + perk.dailyBonus + " daily coins.";
    const payload = gamePayload(createGamePanel({
      title: getFlaticonEmoji("star", getServerEmoji("vip", "⭐")) + " Your perks",
      eyebrow: "ROLE PERKS",
      description: activeDescription,
      sections: ["**Available in this server**\n" + (configured.length ? configured.join("\n") : "No role perks have been set up here yet.")],
      footer: "FIRST MATCHING CONFIGURED ROLE BONUS APPLIES • DAILY REWARDS",
      separators: true
    }));
    await interaction.editReply(payload);
  }
});
