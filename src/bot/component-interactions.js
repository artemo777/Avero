/**
 * Discord.js 14.27 does not expose typed guards for preview component type 26.
 * Discord still delivers these as message-component interactions; the numeric
 * componentType is the stable API discriminator.
 */
export function isButtonLikeInteraction(interaction) {
  return interaction?.isButton?.() === true || interaction?.componentType === 26;
}
