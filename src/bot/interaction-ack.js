import { MessageFlags } from "discord.js";

/**
 * Acknowledge a long-running component before database/settings work.
 * The proxy keeps existing handlers readable while respecting Discord's
 * Components V2 rule: legacy content/embeds/action rows cannot be edited into
 * or out of a V2 message in the same edit.
 */
export async function acknowledgeComponentUpdate(interaction) {
  if (!interaction || typeof interaction.deferUpdate !== "function") {
    throw new TypeError("A Discord component interaction is required.");
  }
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferUpdate();
  }
  return new Proxy(interaction, {
    get(target, property) {
      if (property === "reply") return (...args) => target.followUp(...args);
      if (property === "update") return (payload, ...args) => editAcknowledgedComponent(target, payload, ...args);
      if (property === "editReply") return (payload, ...args) => editAcknowledgedComponent(target, payload, ...args);
      if (property === "deferUpdate") {
        return async (...args) => {
          if (target.deferred || target.replied) return target;
          return target.deferUpdate(...args);
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}

function isComponentsV2(payload) {
  return Boolean((payload?.flags ?? 0) & MessageFlags.IsComponentsV2);
}

function sourceIsComponentsV2(interaction) {
  return Boolean(interaction.message?.flags?.has?.(MessageFlags.IsComponentsV2));
}

function hasLegacyMessageFields(payload) {
  return payload && (
    Object.hasOwn(payload, "content") ||
    Object.hasOwn(payload, "embeds") ||
    (Array.isArray(payload.components) && payload.components.length > 0 && !isComponentsV2(payload))
  );
}

async function editAcknowledgedComponent(interaction, payload, ...args) {
  if (sourceIsComponentsV2(interaction) && hasLegacyMessageFields(payload)) {
    const flags = (payload.flags ?? 0) | MessageFlags.Ephemeral;
    return interaction.followUp({ ...payload, flags });
  }
  if (isComponentsV2(payload)) {
    return interaction.editReply({
      ...payload,
      content: null,
      embeds: [],
      attachments: []
    }, ...args);
  }
  return interaction.editReply(payload, ...args);
}

/**
 * Acknowledge profile commands before settings lookups and make the command's
 * own deferReply call idempotent.
 */
export async function acknowledgeProfileCommand(interaction, flags) {
  if (!interaction || typeof interaction.deferReply !== "function") {
    throw new TypeError("A Discord chat-input interaction is required.");
  }
  await interaction.deferReply({ flags });
  return new Proxy(interaction, {
    get(target, property) {
      if (property === "deferReply") return async () => target;
      if (property === "reply") return (...args) => target.editReply(...args);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}


/** Discord returns code 10062 when an interaction token has expired. */
export function isExpiredInteractionError(error) {
  return Number(error?.code ?? error?.rawError?.code) === 10062;
}
