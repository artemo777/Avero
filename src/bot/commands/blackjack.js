import { randomInt } from "node:crypto";
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } from "discord.js";
import { createCanvas } from "@napi-rs/canvas";
import { createGameSession, getActiveGameSession, completeGameSession } from "../../db/game-session-repository.js";
import { recordGameResult } from "../../db/currency-repository.js";

const SUITS = Object.freeze(["♠", "♥", "♦", "♣"]);
const RANKS = Object.freeze(["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]);
const LOCKS = new Map();

export function blackjackValue(hand) {
  let total = 0;
  let aces = 0;
  for (const card of hand) {
    if (card.rank === "A") { total += 11; aces++; }
    else if (["K", "Q", "J"].includes(card.rank)) total += 10;
    else total += Number(card.rank);
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}

export function createBlackjackDeck(random = randomInt) {
  const deck = SUITS.flatMap((suit) => RANKS.map((rank) => ({ suit, rank })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function cardArt(player, dealer, hideHole, result = null) {
  const width = 900, height = 430;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#101b2b"); bg.addColorStop(1, "#172d35");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#d7b56d"; ctx.font = "bold 22px sans-serif"; ctx.fillText("AVERO  /  BLACKJACK", 34, 42);
  const drawHand = (hand, y, label, conceal = false) => {
    ctx.fillStyle = "#b8c5ce"; ctx.font = "bold 18px sans-serif"; ctx.fillText(label, 36, y - 18);
    hand.forEach((card, index) => {
      const x = 36 + index * 112;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
      ctx.fillStyle = conceal && index === 1 ? "#253f59" : "#f4f1e8";
      ctx.beginPath(); ctx.roundRect(x, y, 92, 132, 10); ctx.fill();
      ctx.restore();
      if (conceal && index === 1) {
        ctx.strokeStyle = "#d7b56d"; ctx.lineWidth = 3; ctx.strokeRect(x + 10, y + 10, 72, 112);
        ctx.fillStyle = "#d7b56d"; ctx.font = "bold 44px sans-serif"; ctx.fillText("A", x + 31, y + 82);
      } else {
        const red = card.suit === "♥" || card.suit === "♦";
        ctx.fillStyle = red ? "#bd3d4b" : "#1d2935";
        ctx.font = "bold 25px sans-serif"; ctx.fillText(card.rank, x + 12, y + 31);
        ctx.font = "36px sans-serif"; ctx.fillText(card.suit, x + 26, y + 83);
        ctx.font = "bold 18px sans-serif"; ctx.fillText(card.rank, x + 66, y + 119);
      }
    });
  };
  drawHand(dealer, 82, "DEALER", hideHole);
  drawHand(player, 270, "YOUR HAND");
  if (result) {
    ctx.fillStyle = "#d7b56d"; ctx.font = "bold 24px sans-serif";
    ctx.fillText(result.toUpperCase(), 640, 345);
  }
  return canvas.toBuffer("image/png");
}

function makeButtons(userId, sessionId, active) {
  const button = (action, label, style, disabled = false) =>
    new ButtonBuilder().setCustomId(["avero", userId, "bj_" + action, sessionId].join("|"))
      .setLabel(label).setStyle(style).setDisabled(disabled);
  return new ActionRowBuilder().addComponents(
    button("hit", "Hit", ButtonStyle.Primary, !active),
    button("stand", "Stand", ButtonStyle.Success, !active)
  );
}

function response(userId, sessionId, state) {
  const finished = state.status !== "active";
  const image = new AttachmentBuilder(cardArt(state.player, state.dealer, !finished && state.dealer.length > 1, state.result), { name: "blackjack.png" });
  const playerTotal = blackjackValue(state.player);
  const dealerTotal = finished ? blackjackValue(state.dealer) : "?";
  const embed = new EmbedBuilder()
    .setColor(finished ? (state.outcome === "win" ? 0x36a879 : state.outcome === "loss" ? 0xc6535c : 0xd7b56d) : 0x526d82)
    .setTitle(finished ? (state.result ?? "Round complete") : "Blackjack")
    .setDescription("**You:** " + playerTotal + "  ·  **Dealer:** " + dealerTotal + "\n" +
      (finished ? "Round recorded in your Avero game stats. No currency is wagered." : "Hit to draw a card, or stand to let the dealer play."))
    .setImage("attachment://blackjack.png")
    .setFooter({ text: "FREE PLAY  •  NO BETS  •  AVERO" });
  return { embeds: [embed], files: [image], components: [makeButtons(userId, sessionId, !finished)], allowedMentions: { parse: [] } };
}

async function withSessionLock(key, fn) {
  const previous = LOCKS.get(key) ?? Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  LOCKS.set(key, current);
  await previous;
  try { return await fn(); }
  finally { release(); if (LOCKS.get(key) === current) LOCKS.delete(key); }
}

async function finish(prisma, interaction, session, state, outcome, result, now) {
  state.status = "complete";
  state.outcome = outcome;
  state.result = result;
  const completed = await completeGameSession(prisma, interaction.guildId, interaction.user.id, session.id, { now, activityType: "blackjack_" + outcome });
  if (completed.count !== 1) return null;
  await recordGameResult(prisma, interaction.guildId, interaction.user.id, "blackjack", outcome, { now });
  return state;
}

export const blackjackCommand = Object.freeze({
  data: Object.freeze({ name: "bj", description: "Play a free, interactive game of blackjack." }),
  async execute(interaction, { prisma, now = new Date(interaction.createdTimestamp ?? Date.now()) } = {}) {
    if (!prisma) throw new Error("Blackjack requires a database client.");
    if (!interaction.guildId) {
      await interaction.reply({ content: "Blackjack is available inside a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply();
    const deck = createBlackjackDeck();
    const state = { deck, player: [deck.pop(), deck.pop()], dealer: [deck.pop(), deck.pop()], status: "active", outcome: null, result: null };
    const total = blackjackValue(state.player);
    if (total === 21) {
      while (blackjackValue(state.dealer) < 17) state.dealer.push(deck.pop());
      const dealer = blackjackValue(state.dealer);
      const outcome = dealer === 21 ? "tie" : "win";
      const result = outcome === "tie" ? "Push — both have blackjack" : "Natural blackjack!";
      const session = await createGameSession(prisma, interaction.guildId, interaction.user.id, "blackjack", state, { now });
      const done = await finish(prisma, interaction, session, state, outcome, result, now);
      await interaction.editReply(done ? response(interaction.user.id, session.id, done) : { content: "That round expired. Run /bj for a fresh hand." });
      return;
    }
    const session = await createGameSession(prisma, interaction.guildId, interaction.user.id, "blackjack", state, { now });
    await interaction.editReply(response(interaction.user.id, session.id, state));
  }
});

export async function handleBlackjackComponent(interaction, prisma) {
  const [, ownerId, action, sessionId] = interaction.customId.split("|");
  if (ownerId !== interaction.user.id) {
    await interaction.reply({ content: "These cards belong to another player. Run /bj to start your own round.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (!["bj_hit", "bj_stand"].includes(action) || !sessionId) {
    await interaction.reply({ content: "That blackjack control is invalid. Run /bj for a new hand.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await withSessionLock(sessionId, async () => {
    const now = new Date();
    const session = await getActiveGameSession(prisma, interaction.guildId, interaction.user.id, sessionId, now);
    if (!session || session.gameId !== "blackjack") {
      await interaction.reply({ content: "This hand expired or has already finished. Run /bj to play again.", flags: MessageFlags.Ephemeral });
      return;
    }
    const state = session.payload;
    if (action === "bj_hit") {
      if (!Array.isArray(state.deck) || !state.deck.length) {
        await interaction.reply({ content: "The deck is unavailable. Run /bj to start a new hand.", flags: MessageFlags.Ephemeral });
        return;
      }
      state.player.push(state.deck.pop());
      if (blackjackValue(state.player) > 21) {
        const done = await finish(prisma, interaction, session, state, "loss", "Bust — dealer wins", now);
        if (!done) return interaction.reply({ content: "This hand is no longer active. Run /bj again.", flags: MessageFlags.Ephemeral });
      } else {
        const updated = await prisma.gameSession.updateMany({
          where: { id: sessionId, guildId: interaction.guildId, userId: interaction.user.id, status: "active", expiresAt: { gt: now } },
          data: { payload: state }
        });
        if (updated.count !== 1) return interaction.reply({ content: "This hand is no longer active. Run /bj again.", flags: MessageFlags.Ephemeral });
      }
    } else {
      while (blackjackValue(state.dealer) < 17 && state.deck.length) state.dealer.push(state.deck.pop());
      const player = blackjackValue(state.player), dealer = blackjackValue(state.dealer);
      const outcome = dealer > 21 || player > dealer ? "win" : player < dealer ? "loss" : "tie";
      const result = outcome === "win" ? "You win" : outcome === "loss" ? "Dealer wins" : "Push — it's a tie";
      const done = await finish(prisma, interaction, session, state, outcome, result, now);
      if (!done) return interaction.reply({ content: "This hand is no longer active. Run /bj again.", flags: MessageFlags.Ephemeral });
    }
    await interaction.update(response(interaction.user.id, sessionId, state));
  });
  return true;
}
