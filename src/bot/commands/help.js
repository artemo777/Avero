import { createGamePanel, gamePayload } from "../game-ui.js";
import { getServerEmoji, getFlaticonEmoji } from "../../../averoui/server-emojis.js";
import { discordMarkdown } from "../../../averoui/markdown.js";

export const helpCommand = Object.freeze({
  data: Object.freeze({ name: "help", description: "Find your way around Avero." }),
  async execute(interaction) {
    await interaction.reply(gamePayload(createGamePanel({
      title: "Avero commands",
      eyebrow: "QUICK GUIDE",
      description: "Coins, games, collectibles, AI and server tools. Pick a command and jump in.",
      sections: [
        discordMarkdown.heading(getFlaticonEmoji("atom", "✦") + " Avero AI", 3) + "\n" + discordMarkdown.bulletList(["/ai ask · Ask questions, get explanations, brainstorm or write with Avero.", "AI replies are private to you."]),
        discordMarkdown.heading(getFlaticonEmoji("coin-hand", getServerEmoji("coin", "🪙")) + " Coins & collectibles", 3) + "\n" + discordMarkdown.bulletList(["/balance · Wallet", " + getFlaticonEmoji("calendar", getServerEmoji("daily", "✨")) + " /daily · Daily coins\n" + getFlaticonEmoji("checklist", getServerEmoji("contracts", "📜")) + " /contracts · Daily goals + bonus coins\n" + getFlaticonEmoji("grid", getServerEmoji("collections", "🗺️")) + " /collections · Three themed sets\n" + getFlaticonEmoji("shopping-cart", getServerEmoji("shop", "🛍️")) + " /shop · Browse collectibles\n" + getFlaticonEmoji("key", getServerEmoji("unlock", "🔓")) + " /buy · Unlock an item\n" + getFlaticonEmoji("folder", getServerEmoji("inventory", "🎒")) + " /inventory · Your collection\n" + getFlaticonEmoji("tools", getServerEmoji("work", "🧰")) + " /work · Earn coins every 60 min\n" + getFlaticonEmoji("globe-share", getServerEmoji("scavenge", "🧭")) + " /scavenge · Explore a route\n + getServerEmoji("vip", "⭐") + " /perks · Role perks"]),
        discordMarkdown.heading(getFlaticonEmoji("atom", getServerEmoji("game", "🎮")) + " Quick games", 3) + "\n" + discordMarkdown.bulletList(["/games · Quick-play menu", "/coinflip · Heads or tails, free play", "/guess · Guess 1–5, free play", "/rps · Rock, paper, scissors", getFlaticonEmoji("key", getServerEmoji("vault", "🔐")) + " /vault · Daily puzzle, free play", "All free games · no wagers"]),
        discordMarkdown.heading(getFlaticonEmoji("identity-card", getServerEmoji("profile", "🏅")) + " Your profile", 3) + "\n" + discordMarkdown.bulletList(["/profile · Wallet, stats and collection", getServerEmoji("reputation", "♥") + " /rep profile · Reputation overview", "/rep give · Award positive or negative reputation", "/rep history · Recent reputation votes", "+rep @member · Give positive reputation", "-rep @member reason · Give negative reputation", getFlaticonEmoji("trophy", getServerEmoji("crown", "🏆")) + " /achievements · Milestones", "/titles · Unlock and equip titles"]),
        discordMarkdown.heading(getFlaticonEmoji("shield", getServerEmoji("staff-member", "🛡️")) + " Server tools", 3) + "\n" + discordMarkdown.bulletList(["/setup · Check server setup", "/config · Server settings (Manage Server)", "/autoresponder · Automatic responses, message milestones and logs (Manage Server)", getFlaticonEmoji("megaphone", getServerEmoji("support", "🛟")) + " Support · Use Avero support link", "/ping · Bot latency"])
      ],
      footer: "AVERO • COMMAND GUIDE",
      separators: true
    })));
  }
});
