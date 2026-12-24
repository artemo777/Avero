export async function isAveroMentionOrReply(message, botUserId) {
  if (!botUserId) return false;
  if (message?.mentions?.users?.has?.(botUserId)) return true;
  if (!message?.reference?.messageId || typeof message.fetchReference !== "function") return false;
  const referencedMessage = await message.fetchReference().catch(() => null);
  return referencedMessage?.author?.id === botUserId;
}
