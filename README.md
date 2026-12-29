# Avero

**A Discord bot for community, games and everyday server life.**

Avero brings a virtual economy, interactive games, profile customisation and useful server tools together in one place. Built with Discord.js and a custom UI toolkit.

## Features

| | |
|---|---|
| **Economy** | Wallets, daily rewards, jobs, contracts, expeditions and a virtual shop. |
| **Games** | Quick-play games, achievements, collections and leaderboards. |
| **Pets & profiles** | Adoptable pets, outfits, profile cards, badges and titles. |
| **Server tools** | Autoresponders, reaction perks, role-based command access and reminders. |
| **Media tools** | GIF conversion, captions, resizing, image filters and local background removal. |
| **Custom interface** | Consistent Discord Components V2 panels and original artwork. |

Use slash commands or the `avero` message prefix. Run `/help` in Discord to see what's available.

## Creator Boost

Creator applications, video submissions, creator analytics, leaderboards, invite attribution, configurable milestone rewards, and official YouTube/TikTok upload monitoring. See [Creator Boost setup](docs/creator-boost.md) for permissions, OAuth credentials and deployment requirements.

## Tech stack

- Node.js 22+
- Discord.js 14
- Prisma ORM
- SQLite or PostgreSQL
- AveroUI, built with Discord Components V2 and Canvas

## Local development

```bash
git clone https://github.com/artemo777/Avero.git
cd Avero
npm install
cp .env.example .env
```

For the optional `/removebg` command, install its CPU-only Python dependencies once with `python3 -m pip install -r requirements-removebg.txt`. GIF and video support also needs FFmpeg installed on the host. Background removal runs locally with one CPU thread and a small U2NetP model; media, model downloads and temporary files are removed after each job, so the model is downloaded again on the next request. No Gemini image API key is used.\n\nThe optional `/removebg` command uses local CPU-only U²-NetP inference through ONNX Runtime. It supports PNG, JPG and WebP images with any salient subject; GIF and video input are not supported. The 4.6 MB model is downloaded into a temporary job folder for each request and deleted afterward. Jobs are serialized and inference is limited to one CPU thread. No Python, FFmpeg or Gemini image API key is required.\n\nAdd your Discord application credentials and database connection to `.env`, then run:

```bash
npm run bot
```

## Development checks

```bash
npm run check
npm test
```

## Project layout

```text
averoui/   Shared UI components and artwork
assets/    Original visual assets
prisma/    Database schemas and migrations
src/bot/   Bot commands and features
test/      Automated tests
```

---

## License

Avero's original project code, documentation and original project materials are licensed under the [MIT License](LICENSE), Copyright (c) 2026 artemo777.

This license does not cover third-party assets (including Flaticon icons), external dependencies, or other materials that carry their own license terms. See [Flaticon asset licensing and attribution](docs/FLATICON_ANIMATED_ICONS.md) for the separate status of the animated icon collection. Third-party dependencies remain subject to their respective licenses.

---

Built for Discord communities.
