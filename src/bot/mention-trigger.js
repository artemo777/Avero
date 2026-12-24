export function hasExplicitAveroMention(message, botUserId) {
  return Boolean(botUserId && message?.mentions?.users?.has?.(botUserId));
}
