import { createGamePanel, gamePayload } from "../game-ui.js";
import { getServerEmoji, getFlaticonEmoji } from "../../../averoui/server-emojis.js";
import { discordMarkdown } from "../../../averoui/markdown.js";

export const helpCommand = Object.freeze({
  data: Object.freeze({ name: "help", description: "Find your way around Avero." }),
  async execute(interaction) {
    const list = discordMarkdown.bulletList;
    const heading = discordMarkdown.heading;
    await interaction.reply(gamePayload(createGamePanel({
      title: "Avero commands",
      eyebrow: "QUICK GUIDE",
      description: "Coins, games, collectibles, AI and server tools. Pick a command and jump in.",
      sections: [
        heading(getFlaticonEmoji("atom", "✦") + " Avero AI", 3) + "\n" + list([
          "/ai ask · Ask questions, get explanations, brainstorm or write with Avero.",
          "AI replies are private to you."
        ]),
        heading(getFlaticonEmoji("coin-hand", getServerEmoji("coin", "🪙")) + " Coins & collectibles", 3) + "\n" + list([
          "/balance · Wallet",
          getFlaticonEmoji("calendar", getServerEmoji("daily", "✨")) + " /daily · Daily coins",
          getFlaticonEmoji("checklist", getServerEmoji("contracts", "📜")) + " /contracts · Daily goals + bonus coins",
          getFlaticonEmoji("grid", getServerEmoji("collections", "🗺️")) + " /collections · Three themed sets",
          getFlaticonEmoji("shopping-cart", getServerEmoji("shop", "🛍️")) + " /shop · Browse collectibles",
          getFlaticonEmoji("key", getServerEmoji("unlock", "🔓")) + " /buy · Unlock an item",
          getFlaticonEmoji("folder", getServerEmoji("inventory", "🎒")) + " /inventory · Your collection",
          getFlaticonEmoji("tools", getServerEmoji("work", "🧰")) + " /work · Earn coins every 60 min",
          getFlaticonEmoji("globe-share", getServerEmoji("scavenge", "🧭")) + " /scavenge · Explore a route",
          getServerEmoji("vip", "⭐") + " /perks · Role perks"
        ]),
        heading(getFlaticonEmoji("atom", getServerEmoji("game", "🎮")) + " Quick games", 3) + "\n" + list([
          "/games · Quick-play menu",
          "/coinflip · Heads or tails, free play",
          "/guess · Guess 1–5, free play",
          "/rps · Rock, paper, scissors",
          getFlaticonEmoji("key", getServerEmoji("vault", "🔐")) + " /vault · Daily puzzle, free play",
          "All free games · no wagers"
        ]),
        heading(getFlaticonEmoji("identity-card", getServerEmoji("profile", "🏅")) + " Your profile", 3) + "\n" + list([
          "/profile · Wallet, stats and collection",
          getServerEmoji("reputation", "♥") + " /rep profile · Reputation overview",
          "/rep give · Award positive or negative reputation",
          "/rep history · Recent reputation votes",
          "+rep @member · Give positive reputation",
          "-rep @member reason · Give negative reputation",
          getFlaticonEmoji("trophy", getServerEmoji("crown", "🏆")) + " /achievements · Milestones",
          "/titles · Unlock and equip titles"
        ]),
        heading(getFlaticonEmoji("shield", getServerEmoji("staff-member", "🛡️")) + " Server tools", 3) + "\n" + list([
          "/setup · Check server setup",
          "/config · Server settings (Manage Server)",
          "/autoresponder · Automatic responses, message milestones and logs (Manage Server)",
          getFlaticonEmoji("megaphone", getServerEmoji("support", "🛟")) + " Support · Use Avero support link",
          "/ping · Bot latency"
        ])
      ],
      footer: "AVERO • COMMAND GUIDE",
      separators: true
    })));
  }
});
