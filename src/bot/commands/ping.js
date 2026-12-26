import { MessageFlags } from "discord.js";
import { createPanel, ICONS, THEME } from "../../../averoui/index.js";
import { getServerEmoji, getFlaticonEmoji } from "../../../averoui/server-emojis.js";

export const pingCommand = Object.freeze({
  data: Object.freeze({
    name: "ping",
    description: "Check Avero's response and gateway latency."
  }),

  async execute(interaction) {
    const serverNow = Date.now();
    const clockDriftMs = serverNow - interaction.createdTimestamp;
    const interactionLatency = Math.max(0, clockDriftMs);
    const gatewayLatency = interaction.client.ws.ping;
    const gatewayStatus = gatewayLatency >= 0 ? gatewayLatency + " ms" : "connecting";

    const panel = createPanel({
      title: getFlaticonEmoji("atom", getServerEmoji("brand-mark-svg", ICONS.brand)) + "  Pong",
      description: getFlaticonEmoji("shield-check", getServerEmoji("success", ICONS.success)) + "  **Online**  ·  Interaction `" + interactionLatency +
        " ms`  ·  Gateway `" + gatewayStatus + "`" +
        (Math.abs(clockDriftMs) > 5000 ? "\\n⚠️ Server clock differs from Discord by `" + Math.round(clockDriftMs / 1000) + "s`. Check host time synchronization." : ""),
      accentColor: THEME.colors.success
    });

    await interaction.reply({
      flags: MessageFlags.IsComponentsV2,
      components: [panel]
    });
  }
});
