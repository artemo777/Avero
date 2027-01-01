import { WORK_JOBS, WORK_PROMOTION_THRESHOLDS, WORK_SHIFT_COOLDOWN_MS } from "../bot/work-catalog.js";

const GLOBAL_SCOPE_ID = "__avero_global__";

const MAX_TRANSACTION_ATTEMPTS = 3;

function isRetryableTransactionError(error) {
  const code = String(error?.code ?? "");
  const message = String(error?.message ?? "");
  return code === "P2034" || /SQLITE_BUSY|database is locked|transaction conflict|write conflict/i.test(message);
}

async function retryTransaction(prisma, operation) {
  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt++) {
    try {
      return await prisma.$transaction(operation);
    } catch (error) {
      if (!isRetryableTransactionError(error) || attempt === MAX_TRANSACTION_ATTEMPTS - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  throw new Error("Work transaction retry limit reached.");
}

function key(guildId, userId) {
  if (typeof guildId !== "string" || !guildId.trim() || typeof userId !== "string" || !userId.trim()) {
    throw new TypeError("A guild and member are required.");
  }
  return { guildId: GLOBAL_SCOPE_ID, userId: userId.trim() };
}

export async function getMemberJob(prisma, guildId, userId) {
  const current = await prisma.memberJob.findUnique({ where: { guildId_userId: key(guildId, userId) } });
  return current?.jobId === "unemployed" ? null : current;
}

export async function applyForJob(prisma, guildId, userId, jobId) {
  const memberKey = key(guildId, userId);
  const job = WORK_JOBS.find((entry) => entry.id === jobId);
  if (!job) throw new RangeError("Choose a job from the Avero work list.");

  try {
    return await retryTransaction(prisma, async (tx) => {
      const existing = await tx.memberJob.findUnique({ where: { guildId_userId: memberKey } });
      if (existing && existing.jobId !== "unemployed") {
        return {
          applied: false,
          reason: existing.jobId === jobId ? "already_in_job" : "employed",
          current: existing,
          job
        };
      }

      const careerShifts = existing?.careerShifts ?? 0;
      if (careerShifts < job.requiredShifts) {
        return { applied: false, reason: "locked", requiredShifts: job.requiredShifts, careerShifts, job };
      }

      if (!existing) {
        const current = await tx.memberJob.create({ data: { ...memberKey, jobId } });
        return { applied: true, current, job };
      }

      const updated = await tx.memberJob.updateMany({
        where: { ...memberKey, jobId: "unemployed", careerShifts },
        data: { jobId, shifts: 0, promotions: 0 }
      });
      if (updated.count === 1) {
        return {
          applied: true,
          current: await tx.memberJob.findUnique({ where: { guildId_userId: memberKey } }),
          job
        };
      }

      const latest = await tx.memberJob.findUnique({ where: { guildId_userId: memberKey } });
      return {
        applied: false,
        reason: latest?.jobId === jobId ? "already_in_job" : latest?.jobId === "unemployed" ? "locked" : "employed",
        current: latest,
        job,
        ...(latest?.jobId === "unemployed" ? { careerShifts: latest.careerShifts ?? 0, requiredShifts: job.requiredShifts } : {})
      };
    });
  } catch (error) {
    // Two first-time applications can race on the unique member/job key.
    // Return the winner's current state instead of failing the interaction.
    if (error?.code !== "P2002") throw error;
    const current = await prisma.memberJob.findUnique({ where: { guildId_userId: memberKey } });
    if (!current) throw error;
    return {
      applied: false,
      reason: current.jobId === jobId ? "already_in_job" : current.jobId === "unemployed" ? "locked" : "employed",
      current,
      job,
      ...(current.jobId === "unemployed" ? { careerShifts: current.careerShifts ?? 0, requiredShifts: job.requiredShifts } : {})
    };
  }
}

export async function resignFromJob(prisma, guildId, userId) {
  const memberKey = key(guildId, userId);

  // A shift can update counters and lastShiftAt while resignation is being
  // processed. Those fields do not identify a different career. Retry using
  // the latest lifetime counter, and only refuse if the active job changed.
  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt++) {
    const result = await retryTransaction(prisma, async (tx) => {
      const current = await tx.memberJob.findUnique({ where: { guildId_userId: memberKey } });
      if (!current || current.jobId === "unemployed") return { resigned: false, reason: "not_employed" };

      const resigned = await tx.memberJob.updateMany({
        where: {
          ...memberKey,
          jobId: current.jobId,
          careerShifts: current.careerShifts ?? 0
        },
        data: { jobId: "unemployed", shifts: 0, promotions: 0 }
      });
      if (resigned.count === 1) return { resigned: true, current };

      const latest = await tx.memberJob.findUnique({ where: { guildId_userId: memberKey } });
      if (!latest || latest.jobId === "unemployed") {
        return { resigned: false, reason: "not_employed", current: latest };
      }
      if (latest.jobId !== current.jobId) {
        return { resigned: false, reason: "state_changed", current: latest };
      }
      return { resigned: false, reason: "retry", current: latest };
    });
    if (result.reason !== "retry") return result;
  }

  const latest = await prisma.memberJob.findUnique({ where: { guildId_userId: memberKey } });
  if (!latest || latest.jobId === "unemployed") return { resigned: false, reason: "not_employed", current: latest };
  return { resigned: false, reason: "state_changed", current: latest };
}

export async function runJobShift(prisma, guildId, userId, { now = new Date(), cooldownMs = WORK_SHIFT_COOLDOWN_MS, bonusCoins = 0 } = {}) {
  const memberKey = key(guildId, userId);
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new TypeError("now must be a valid Date.");
  if (!Number.isSafeInteger(cooldownMs) || cooldownMs <= 0) throw new TypeError("Work cooldown must be a positive safe integer.");
  if (!Number.isSafeInteger(bonusCoins) || bonusCoins < 0 || bonusCoins > 100) throw new TypeError("Work bonus must be an integer from 0 to 100.");

  // Re-read the job inside each transaction attempt. A concurrent shift,
  // resignation, or career change must not leave this command working from
  // a stale snapshot.
  for (let attempt = 0; attempt < 5; attempt++) {
    const result = await retryTransaction(prisma, async (tx) => {
      const current = await tx.memberJob.findUnique({ where: { guildId_userId: memberKey } });
      if (!current || current.jobId === "unemployed") return { worked: false, reason: "not_employed" };
      const job = WORK_JOBS.find((entry) => entry.id === current.jobId);
      if (!job) throw new Error("The saved Avero job is not in the current job list.");
      const nextAt = current.lastShiftAt ? new Date(current.lastShiftAt.getTime() + cooldownMs) : null;
      if (nextAt && nextAt > now) return { worked: false, reason: "cooldown", nextAt, current, job, cooldownMs };

      await tx.currencyAccount.upsert({ where: { guildId_userId: memberKey }, create: memberKey, update: {} });
      const nextShifts = current.shifts + 1;
      const nextPromotions = Math.min(3, WORK_PROMOTION_THRESHOLDS.filter((threshold) => nextShifts >= threshold).length);
      const salary = Math.round(job.salary * (1 + current.promotions * 0.15)) + bonusCoins;
      const updatedJob = await tx.memberJob.updateMany({
        where: {
          ...memberKey,
          jobId: current.jobId,
          shifts: current.shifts,
          careerShifts: current.careerShifts,
          promotions: current.promotions
        },
        data: { shifts: nextShifts, careerShifts: { increment: 1 }, promotions: nextPromotions, lastShiftAt: now }
      });
      if (updatedJob.count !== 1) {
        const latest = await tx.memberJob.findUnique({ where: { guildId_userId: memberKey } });
        if (!latest || latest.jobId === "unemployed") {
          return { worked: false, reason: "state_changed", current: latest, job };
        }
        const latestNextAt = latest.lastShiftAt ? new Date(latest.lastShiftAt.getTime() + cooldownMs) : null;
        if (latestNextAt && latestNextAt > now) {
          return { worked: false, reason: "cooldown", nextAt: latestNextAt, current: latest, job, cooldownMs };
        }
        return { worked: false, reason: "retry", current: latest, job };
      }
      await tx.currencyAccount.updateMany({ where: memberKey, data: { balance: { increment: salary } } });
      await tx.currencyTransaction.create({ data: { ...memberKey, amount: salary, currency: "coins", type: "work_shift", createdAt: now } });
      const [account, updated] = await Promise.all([
        tx.currencyAccount.findUnique({ where: { guildId_userId: memberKey } }),
        tx.memberJob.findUnique({ where: { guildId_userId: memberKey } })
      ]);
      return {
        worked: true, salary, account, current: updated, job, cooldownMs,
        promoted: nextPromotions > current.promotions,
        promotion: nextPromotions,
        nextPromotionAt: WORK_PROMOTION_THRESHOLDS[nextPromotions] ?? null
      };
    });
    if (result.reason !== "retry") return result;
    // A competing shift may win the compare-and-set between our read and
    // update. Give its transaction time to commit, then re-read and classify
    // the latest state instead of reporting a false career-state change.
    await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
  }
  const latest = await prisma.memberJob.findUnique({ where: { guildId_userId: memberKey } });
  return { worked: false, reason: "state_changed", current: latest };
}
