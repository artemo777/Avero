const CACHE_TTL_MS = 3000;
const ruleCache = new Map();
function validGuildId(value) {
  if (typeof value !== "string" || !/^\d{17,20}$/.test(value)) throw new TypeError("Invalid Discord server ID.");
  return value;
}
function invalidate(guildId) { ruleCache.delete(guildId); }
// Media attachment state is encoded inside responseContent; it is UI-only metadata,
// not a Prisma column. Never forward it to create/update operations.
function persistenceData(data) {
  const { mediaAttached: _mediaAttached, ...persisted } = data;
  return persisted;
}
export async function listAutoResponseRules(prisma, guildId, { force = false } = {}) {
  const key = validGuildId(guildId);
  const cached = ruleCache.get(key);
  if (!force && cached && cached.expiresAt > Date.now()) return cached.value;
  const rules = await prisma.autoResponseRule.findMany({ where: { guildId: key }, orderBy: [{ priority: "desc" }, { createdAt: "asc" }] });
  ruleCache.set(key, { value: rules, expiresAt: Date.now() + CACHE_TTL_MS });
  return rules;
}
export async function createAutoResponseRule(prisma, guildId, data) {
  const key = validGuildId(guildId);
  const rule = await prisma.autoResponseRule.create({ data: { ...persistenceData(data), guildId: key } });
  invalidate(key); return rule;
}
export async function updateAutoResponseRule(prisma, guildId, ruleId, data) {
  const key = validGuildId(guildId);
  const result = await prisma.autoResponseRule.updateMany({ where: { id: ruleId, guildId: key }, data: persistenceData(data) });
  invalidate(key); return result.count;
}
export async function deleteAutoResponseRule(prisma, guildId, ruleId) {
  const key = validGuildId(guildId);
  const result = await prisma.autoResponseRule.deleteMany({ where: { id: ruleId, guildId: key } });
  if (result.count) await prisma.autoResponseCooldown.deleteMany({ where: { ruleId } });
  invalidate(key); return result.count;
}
export async function createAutoResponseLog(prisma, data) { return prisma.autoResponseLog.create({ data }); }
export async function getAutoResponseStats(prisma, guildId) {
  const key = validGuildId(guildId);
  const [total, recent] = await Promise.all([
    prisma.autoResponseLog.count({ where: { guildId: key, status: "sent" } }),
    prisma.autoResponseLog.count({ where: { guildId: key, status: "sent", createdAt: { gte: new Date(Date.now() - 86400000) } } })
  ]);
  return { total, recent };
}

export async function getAutoResponseLogs(prisma, guildId, take = 10) {
  const key = validGuildId(guildId);
  return prisma.autoResponseLog.findMany({
    where: { guildId: key },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(Number(take) || 10, 1), 25),
    select: { ruleId: true, userId: true, channelId: true, status: true, createdAt: true }
  });
}

export async function listAutoResponseMilestones(prisma, guildId) {
  const key = validGuildId(guildId);
  return prisma.autoResponseMilestone.findMany({
    where: { guildId: key },
    orderBy: { threshold: "asc" }
  });
}
export async function upsertAutoResponseMilestone(prisma, guildId, threshold, responseContent) {
  const key = validGuildId(guildId);
  return prisma.autoResponseMilestone.upsert({
    where: { guildId_threshold: { guildId: key, threshold } },
    create: { guildId: key, threshold, responseContent, enabled: true },
    update: { responseContent, enabled: true }
  });
}
export async function removeAutoResponseMilestone(prisma, guildId, threshold) {
  const key = validGuildId(guildId);
  return prisma.autoResponseMilestone.deleteMany({ where: { guildId: key, threshold } });
}
export async function toggleAutoResponseMilestone(prisma, guildId, threshold, enabled) {
  const key = validGuildId(guildId);
  return prisma.autoResponseMilestone.updateMany({
    where: { guildId: key, threshold },
    data: { enabled }
  });
}
