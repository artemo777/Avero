# Flaticon animated icon integration

Avero's maintainer supplied a ZIP containing 65 numeric GIF files from Flaticon. The files are mapped to descriptive names in `averoui/flaticon-icons.js`. Avero also includes 24 original gradient accent emoji designs in `assets/icons/profile-accent-sheet.svg`; they are cropped to 128×128 PNGs at upload time and do not depend on the Flaticon ZIP.

## Import locally

The original ZIP has GIFs too large for Discord's emoji upload limit. Use the optimized archive prepared for Avero (65 GIFs, 128×128, 12 fps, 48-color palette, 2.6 MB total; each GIF is below 256 KiB). Upload that ZIP to the bot host, then run:

```bash
npm run assets:import-flaticon -- /path/to/avero-flaticon-discord-optimized.zip
```

This writes the GIFs to `assets/flaticon/`, which is deliberately git-ignored. The binary assets therefore stay on the operator's deployment disk rather than being redistributed in Avero's public source repository. The import script validates the expected 65 source IDs and rejects files above 256 KiB.

## Discord display limitations

Discord does not allow arbitrary GIF files to be used as inline message glyphs or button emojis. Inline animated icons must be uploaded as animated custom emojis to a server where Avero can access them. The bot's existing server-emoji resolver can then use those custom emoji IDs. GIF attachments can instead be displayed as media in supported message layouts; they cannot replace every inline emoji position.

The 65 GIFs are 640x640 source files totaling about 30.1 MB before any optional optimization. Keep them out of startup loading paths and load only the icon needed by a response. The 24 accent emojis are original static gradient PNGs generated from the local SVG sprite sheet.

## Native emoji use in Avero UI

Use `getFlaticonEmoji("shopping-cart", fallback)` for a specific uploaded Avero emoji. The helper resolves the descriptive Flaticon registry key to its live `avero_*` Discord custom emoji ID and preserves animated markup. Use `getServerEmoji(purpose, fallback)` when a feature should choose among the server's existing semantic aliases.

Use icons only where their meaning fits the UI: wallet/bank/coin-hand icons for balances and currency, shopping-cart for the shop, folder/list/grid for inventory and collections, calendar/stopwatch/hourglass for daily rewards and cooldowns, key/shield/shield-check for vault and permissions, tools/checklist/document for work and contracts, target for guessing, and trophy/award/verified-badge for achievements. Use atom/lightbulb/code for AI and technical features. Use sparkle-burst/star/flame only for rewards, streaks, or celebrations. Countdown digits and music icons stay in countdown or music features; do not repurpose them as generic decoration. Do not use a merely available icon if its meaning does not fit. If no suitable uploaded icon exists, use a relevant Unicode Discord emoji as the fallback. `getFlaticonEmoji(name, fallback)` and `getServerEmoji(purpose, fallback)` must always receive a meaningful fallback so missing server uploads never create broken markup.

## Relationship to the Avero project license

Avero's root [MIT License](../LICENSE) applies to Avero-owned project code and original project materials. It does not relicense these third-party Flaticon GIFs or grant additional rights in them. The icon registry and integration code can be used under Avero's project license, but the GIF files themselves remain subject to Flaticon's applicable license and attribution requirements. Other third-party dependencies and assets retain their own license terms.

## Usage and redistribution caution

Flaticon's published free-license certificate describes the free grant as non-transferable and non-sublicensable, requires attribution to the relevant author, and says Flaticon content may not be distributed unless expressly authorized. Attribution alone should therefore not be treated as permission to redistribute the GIF files or make them available as downloadable assets. Before enabling the documented Discord custom-emoji upload workflow for a public deployment, confirm that the specific license obtained for these 65 icons permits that use and the way Discord makes the emojis available to server members. Keep the source GIFs out of the public repository unless separate redistribution permission is documented.

## Attribution gate

The supplied ZIP contains numeric filenames only and no author names or per-icon source URLs. Flaticon's free licence requires attribution to each author. The collection page identifies the collection but does not identify the individual creators of these 65 files. Before a public release that includes or uses these assets, populate a private attribution register with each creator's exact name and the matching Flaticon asset page. Do not treat the generic collection URL as a substitute for creator attribution.


## Install as server emojis

After importing the optimized ZIP and deploying the branch, use `/admin emojis action:Status` to inspect the server, then `/admin emojis action:Sync missing emojis` to upload the missing ones. The command requires the operator's Manage Server permission and the bot's Manage Expressions permission. It uploads only missing `avero_*` names, including the 65 animated icons and 24 static `avero_accent_*` gradient emojis, stops if Discord rejects an upload (for example, because the server has no remaining emoji slots), and never deletes existing emojis. The command can be run again after server capacity is increased.


Public bot safety note: the admin emoji cleanup action removes only emoji names with the avero_ prefix. It must never delete unrelated emojis belonging to a server. Global economy inspection and inventory adjustment are restricted to the Avero application owner because those records are shared across all servers.


For public deployments, Flaticon GIF uploads are disabled by default. Keep `AVERO_FLATICON_EMOJI_UPLOAD_ENABLED=false` until the exact asset licenses expressly permit the upload and redistribution workflow. Original Avero gradient accent emojis can still be synchronized without enabling the Flaticon pack.
