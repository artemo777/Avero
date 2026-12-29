import { MessageFlags } from "discord.js";
import { createGamePanel, gamePayload, renderPromotionAnnouncement, renderWorkJobsPage } from "../game-ui.js";
import { getCurrencyPurchases } from "../../db/currency-repository.js";
import { WORK_JOBS, WORK_PROMOTION_THRESHOLDS } from "../work-catalog.js";
import { getFlaticonEmoji } from "../../../averoui/server-emojis.js";
import { bold, inlineCode, discordTimestamp } from "../../../averoui/index.js";
import { applyForJob, getMemberJob, resignFromJob, runJobShift } from "../../db/work-repository.js";

function panel(title, description) {
  return gamePayload(createGamePanel({
    title: getFlaticonEmoji("tools", "🧰") + " " + title, description, eyebrow: "AVERO WORK", footer: "VIRTUAL COINS ONLY"
  }));
}


export const workCommand = Object.freeze({
  data: Object.freeze({
    name: "work",
    description: "Browse careers, apply, and earn coins from shifts.",
    options: [
      { type: 1, name: "list", description: "Browse careers in pages of five." },
      { type: 1, name: "apply", description: "Apply for a career.", options: [{ type: 3, name: "job", description: "Choose a career.", required: true, choices: WORK_JOBS.map((job) => ({ name: job.name, value: job.id })) }] },
      { type: 1, name: "shift", description: "Complete a shift and earn your salary." },
      { type: 1, name: "info", description: "View your job, shifts, and promotions." },
      { type: 1, name: "resign", description: "Leave your current job." }
    ]
  }),
  async execute(interaction, { prisma, now = new Date(interaction.createdTimestamp ?? Date.now()) } = {}) {
    if (!prisma) throw new Error("Work command requires a database client.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!interaction.guildId) {
      await interaction.editReply({ content: "Work is available inside a server." });
      return;
    }
    const action = interaction.options.getSubcommand();
    if (action === "list") return interaction.editReply(await renderWorkJobsPage(interaction.user.id, 0));
    if (action === "apply") {
      const jobId = interaction.options.getString("job", true);
      const result = await applyForJob(prisma, interaction.guildId, interaction.user.id, jobId);
      const description = result.applied
        ? getFlaticonEmoji("rocket", "🧰") + " **" + result.job.name + "** · " + result.job.salary + " coins/shift\n" + result.job.description + "\n\nCareer progress: **" + (result.current.careerShifts ?? 0) + "** lifetime shifts. Complete five more shifts to unlock the next career."
        : result.reason === "locked" ? "**Career locked** · This role requires **" + result.requiredShifts + "** lifetime shifts. You have **" + result.careerShifts + "**; complete **" + (result.requiredShifts - result.careerShifts) + "** more shifts."
        : result.reason === "employed" ? "You're already working as **" + result.current.jobId.replaceAll("_", " ") + "**. Resign first to change careers."
          : "You're already employed as **" + result.job.name + "**.";
      return interaction.editReply(panel(result.applied ? "Application accepted" : "Already employed", description));
    }
    if (action === "info") {
      const current = await getMemberJob(prisma, interaction.guildId, interaction.user.id);
      if (!current) return interaction.editReply(panel("No active job", "Browse " + inlineCode("/work list") + " and apply for a career to get started."));
      const job = WORK_JOBS.find((entry) => entry.id === current.jobId);
      const next = WORK_PROMOTION_THRESHOLDS[current.promotions] ?? null;
      const stars = "★".repeat(current.promotions) + "☆".repeat(3 - current.promotions);
      return interaction.editReply(panel(job.name + " " + stars, current.shifts + " shifts completed · " + current.promotions + "/3 promotions\nSalary: " + Math.round(job.salary * (1 + current.promotions * 0.15)) + " coins/shift\n" + (next ? (next - current.shifts) + " shifts to next promotion." : "Top rank reached.")));
    }
    if (action === "resign") {
      const result = await resignFromJob(prisma, interaction.guildId, interaction.user.id);
      const title = result.resigned ? "Career ended" : result.reason === "state_changed" ? "Job status changed" : "No active job";
      const description = result.resigned
        ? "You left your role. Your completed-shift history ends here."
        : result.reason === "state_changed"
          ? "Your job changed while this request was processing. Run " + inlineCode("/work info") + " to check your current status, then try again if needed."
          : "You don't have a job to resign from.";
      return interaction.editReply(panel(title, description));
    }
    if (action === "shift") {
      const purchases = await getCurrencyPurchases(prisma, interaction.guildId, interaction.user.id);
      const ownedTools = new Set(purchases.map((purchase) => purchase.itemId));
      const result = await runJobShift(prisma, interaction.guildId, interaction.user.id, {
        cooldownMs: ownedTools.has("hourglass") ? 55 * 60 * 1000 : undefined,
        bonusCoins: ownedTools.has("repair_kit") ? 5 : 0,
        // Work timestamps are written using the host clock; use that same clock
        // for cooldown checks instead of Discord interaction creation time.
        now: new Date()
      });
      const description = result.worked
        ? getFlaticonEmoji("coin-hand", "🪙") + " " + bold("+" + result.salary.toLocaleString("en-US") + " coins") + " · " + result.job.name + "\nWallet: **" + result.account.balance.toLocaleString("en-US") + "**\n" + result.current.shifts + " shifts · " + "★".repeat(result.current.promotions) + "☆".repeat(3 - result.current.promotions) +
          (result.promoted ? "\n\n" + getFlaticonEmoji("rocket", "★") + " Promotion earned! Your next shift pays more." : "")
        : result.reason === "not_employed" ? "Apply for a career first with " + inlineCode("/work list") + "."
          : result.reason === "state_changed" ? "Your work status changed while this shift was processing. Please run " + inlineCode("/work shift") + " again."
            : "Next shift " + discordTimestamp(result.nextAt, "R") + " (" + discordTimestamp(result.nextAt, "f") + ").";
      await interaction.editReply(panel(result.worked ? "Shift complete" : "Work unavailable", description));
      const promotionAnnouncement = renderPromotionAnnouncement(result, interaction.user.id);
      if (promotionAnnouncement && interaction.channel?.isTextBased?.() && typeof interaction.channel.send === "function") {
        await interaction.channel.send({ ...promotionAnnouncement, allowedMentions: { parse: [] } });
      }
      return;
    }
  }
});
