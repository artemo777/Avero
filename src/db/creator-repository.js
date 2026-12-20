const CREATOR_STATUSES = new Set(["pending", "approved", "rejected"]);

export async function createCreatorApplication(prisma, { guildId, userId, platform, profileUrl, about }) {
  if (!guildId || !userId) throw new TypeError("A server and creator are required.");
  if (!["youtube", "tiktok"].includes(platform)) throw new TypeError("Choose YouTube or TikTok.");
  const existing = await prisma.creatorApplication.findFirst({
    where: { guildId, userId, status: { in: ["pending", "approved"] } },
    orderBy: { createdAt: "desc" }
  });
  if (existing) return { application: existing, created: false };
  const application = await prisma.creatorApplication.create({
    data: { guildId, userId, platform, profileUrl, about, status: "pending" }
  });
  return { application, created: true };
}

export async function deletePendingCreatorApplication(prisma, applicationId) {
  return prisma.creatorApplication.deleteMany({
    where: { id: applicationId, status: "pending" }
  });
}

export async function setCreatorApplicationMessage(prisma, applicationId, channelId, messageId) {
  return prisma.creatorApplication.update({
    where: { id: applicationId },
    data: { applicationChannelId: channelId, applicationMessageId: messageId }
  });
}

export async function decideCreatorApplication(prisma, { applicationId, guildId, reviewerId, decision, reason = null }) {
  if (!CREATOR_STATUSES.has(decision) || decision === "pending") throw new TypeError("Choose approve or reject.");
  return prisma.$transaction(async (tx) => {
    const current = await tx.creatorApplication.findFirst({ where: { id: applicationId, guildId } });
    if (!current) return { status: "missing" };
    if (current.status !== "pending") return { status: "already_decided", application: current };
    const result = await tx.creatorApplication.updateMany({
      where: { id: applicationId, guildId, status: "pending" },
      data: { status: decision, reviewedById: reviewerId, reviewedAt: new Date(), reviewReason: reason }
    });
    if (!result.count) return { status: "already_decided", application: current };
    return {
      status: "updated",
      application: await tx.creatorApplication.findUnique({ where: { id: applicationId } })
    };
  });
}

export async function isApprovedCreator(prisma, guildId, userId) {
  return Boolean(await prisma.creatorApplication.findFirst({
    where: { guildId, userId, status: "approved" },
    select: { id: true }
  }));
}

export async function recordCreatorVideo(prisma, { guildId, userId, platform, videoUrl, title, channelId, messageId }) {
  return prisma.creatorVideo.create({
    data: { guildId, userId, platform, videoUrl, title, channelId, messageId }
  });
}
