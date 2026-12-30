import { MessageFlags } from "discord.js";
import { sendRawComponentsV2Reply, DISCORD_COMPONENT_TYPES as T } from "../discord-new-components.js";
import { createCollapsible, createOverflowMenu, createOverflowMenuRow } from "../../../averoui/index.js";

const text = (content) => ({ type: T.TEXT_DISPLAY, content });

const helpItems = [
  { label: "Coins & collectibles", description: "Wallet, rewards and your collection", expanded: true, components: [text(
    "**/balance** · View your wallet\n**/daily** · Claim daily coins\n**/work** · Earn coins\n**/contracts** · Daily goals\n**/collections** · Explore themed sets\n**/shop** · Browse collectibles\n**/buy** · Unlock an item\n**/inventory** · View your collection\n**/scavenge** · Explore a route\n**/perks** · View role perks\n**/ask** · Send a coin request"
  )] },
  { label: "Games", description: "Avero's free mini-games", components: [text(
    "**/games** · Open the game directory\n**/pattern** · Pattern Forge sequence memory\\n**/coinflip** · Heads or tails\n**/guess** · Guess 1–5\n**/rps** · Rock, paper, scissors\n**/vault** · Daily puzzle\n**Pick the Star** · Find the hidden star\n**Mine Tiles** · Explore a small grid\n-# Avero mini-games are free to play; no wagers."
  )] },
  { label: "Profiles, pets & reminders", description: "Customize your identity and companion", components: [text(
    "**/profile** · View your profile card\n**/profile-edit** · Update your bio or banner\n**/achievements** · View milestones\n**/titles** · Unlock and equip titles\n**/leaderboard** · Browse global rankings\n**/rep** · View or give reputation\n**/pet** · Adopt and care for a companion\n**/reminders** · Manage opt-in reminders"
  )] },
  { label: "Server tools", description: "Administration and automation", components: [text(
    "**/setup** · Check server setup\n**/config** · Server settings (Administrator or assigned staff role)\n**/admin** · Owner administration tools\n**/autoresponder** · Automatic responses and milestones\n**/creator apply** · Apply to Creator Boost\n**/creator status** · Check your application\n**/creator withdraw** · Withdraw a pending application\n**/creator submit** · Share a video\n**/creator dashboard** · View stats and rewards\n**/creator leaderboard** · Browse creator rankings\n**/creator privacy** · Manage invite attribution\n**/creator connect / disconnect** · Manage platform links\n**/ping** · Check bot latency\n**/help** · Open this command guide\n**Support** · Get help with Avero"
  )] },
  { label: "Avero AI", description: "Ask, learn and create", components: [text(
    "**/ai ask** · Ask questions, get explanations, brainstorm or write.\n**/convert** · Convert and edit media files.\n**/removebg** · Remove backgrounds locally from images, GIFs and short videos.\n-# AI replies are private to you."
  )] }
];

export const helpCommand = Object.freeze({
  data: Object.freeze({ name: "help", description: "Find your way around Avero." }),
  async execute(interaction) {
    const components = [{
      type: T.CONTAINER,
      accent_color: 0x8b7cff,
      components: [
        text("-# AVERO / QUICK GUIDE\n# Avero commands\nFind a feature below: /collections, free games, profiles, pets, reminders, server tools and Avero AI. Expand a section to see its commands."),
        createCollapsible({ items: helpItems }),
        createOverflowMenuRow({
          menus: [createOverflowMenu({
            groups: [{
              label: "Quick help",
              items: [
                { customId: "avero-help|profile", label: "Profile help", description: "How profile customization works" },
                { customId: "avero-help|pet", label: "Pet Club help", description: "Adoption, care and outfits" },
                { customId: "avero-help|admin", label: "Server setup help", description: "Permissions and configuration" }
              ]
            }]
          })]
        }),
        text("-# AVERO • COMMAND GUIDE")
      ]
    }];
    if (!interaction.token) {
      await interaction.reply({ flags: MessageFlags.IsComponentsV2, components });
      return;
    }
    await sendRawComponentsV2Reply(interaction, components);
  }
});
