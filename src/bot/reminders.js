import { deliverDueCommandReminders } from "../db/reminder-repository.js";
export function startCommandReminders(client, prisma, logger = console) {
  let stopped = false;
  let running = false;
  const tick = async () => {
    if (stopped || running || !client.isReady()) return;
    running = true;
    try {
      await deliverDueCommandReminders(client, prisma, new Date(), logger);
    } catch (error) {
      logger.error?.("Avero command reminder scheduler failed:", error);
    } finally {
      running = false;
    }
  };
  const interval = setInterval(() => { void tick(); }, 20_000);
  interval.unref?.();
  void tick();
  return () => {
    stopped = true;
    clearInterval(interval);
  };
}
