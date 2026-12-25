export function hasExplicitAveroMention(message, botUserId) {
  if (!botUserId || typeof message?.content !== "string") return false;
  // Discord may add the replied-to user to mentions.users even when the
  // author did not type a mention. Only the literal message token is explicit.
  return new RegExp("<@!?" + botUserId + ">").test(message.content);
}
