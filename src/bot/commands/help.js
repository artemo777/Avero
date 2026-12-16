import { createGamePanel, gamePayload } from "../game-ui.js";
import { getServerEmoji, getFlaticonEmoji } from "../../../averoui/server-emojis.js";

export const helpCommand = Object.freeze({
  data: Object.freeze({ name: "help", description: "Find your way around Avero." }),
  async execute(interaction) {
    await interaction.reply(gamePayload(createGamePanel({
      title: "Avero commands",
      eyebrow: "QUICK GUIDE",
      description: "Coins, games, collectibles, AI and server tools. Pick a command and jump in.",
      sections: [
        "**" + getFlaticonEmoji("atom", "✦") + " Avero AI**\n/ai ask · Ask questions, get explanations, brainstorm or write with Avero.\nAI replies are private to you.",
        "**" + getFlaticonEmoji("coin-hand", getServerEmoji("coin", "🪙")) + " Coins & collectibles**\n/balance · Wallet\n" + getFlaticonEmoji("calendar", getServerEmoji("daily", "✨")) + " /daily · Daily coins\n" + getFlaticonEmoji("checklist", getServerEmoji("contracts", "📜")) + " /contracts · Daily goals + bonus coins\n" + getFlaticonEmoji("grid", getServerEmoji("collections", "🗺️")) + " /collections · Three themed sets\n" + getFlaticonEmoji("shopping-cart", getServerEmoji("shop", "🛍️")) + " /shop · Browse collectibles\n" + getFlaticonEmoji("key", getServerEmoji("unlock", "🔓")) + " /buy · Unlock an item\n" + getFlaticonEmoji("folder", getServerEmoji("inventory", "🎒")) + " /inventory · Your collection\n" + getFlaticonEmoji("tools", getServerEmoji("work", "🧰")) + " /work · Earn coins every 60 min\n" + getFlaticonEmoji("globe-share", getServerEmoji("scavenge", "🧭")) + " /scavenge · Explore a route\n" + getServerEmoji("vip", "⭐") + " /perks · Role perks",
        "**" + getFlaticonEmoji("atom", getServerEmoji("game", "🎮")) + " Quick games**\n/games · Quick-play menu\n/coinflip · Heads or tails, free play\n/guess · Guess 1–5, free play\n/rps · Rock, paper, scissors\n" + getFlaticonEmoji("key", getServerEmoji("vault", "🔐")) + " /vault · Daily puzzle, free play\nPick the Star · Find the hidden star\nMine Tiles · Explore a small grid\nAll free games · no wagers",
        "**" + getFlaticonEmoji("identity-card", getServerEmoji("profile", "🏅")) + " Your profile**\n/profile · Wallet, stats and collection\n" + getServerEmoji("reputation", "♥") + " /rep profile · Reputation overview\n/rep give · Award positive or negative reputation\n/rep history · Recent reputation votes\n+rep @member · Give positive reputation\n-rep @member reason · Give negative reputation\n" + getFlaticonEmoji("trophy", getServerEmoji("crown", "🏆")) + " /achievements · Milestones\n/titles · Unlock and equip titles\n/pet · Adopt one of 24 companions, animate its look and collect outfits\n/reminders · Opt-in daily command reminders\n",
        "**" + getFlaticonEmoji("shield", getServerEmoji("staff-member", "🛡️")) + " Server tools**\n/setup · Check server setup\n/config · Server settings (Manage Server)\n/autoresponder · Automatic responses, message milestones and logs (Manage Server)\n" + getFlaticonEmoji("megaphone", getServerEmoji("support", "🛟")) + " Support · Use Avero support link\n/ping · Bot latency"
      ],
      footer: "AVERO • COMMAND GUIDE",
      separators: true
    })));
  }
});
