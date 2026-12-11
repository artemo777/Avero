# Flaticon animated icon integration

Avero's maintainer supplied a ZIP containing 65 numeric GIF files from Flaticon. The files are mapped to descriptive names in `averoui/flaticon-icons.js`.

## Import locally

The original ZIP has GIFs too large for Discord's emoji upload limit. Use the optimized archive prepared for Avero (65 GIFs, 128×128, 12 fps, 48-color palette, 2.6 MB total; each GIF is below 256 KiB). Upload that ZIP to the bot host, then run:

```bash
npm run assets:import-flaticon -- /path/to/avero-flaticon-discord-optimized.zip
```

This writes the GIFs to `assets/flaticon/`, which is deliberately git-ignored. The binary assets therefore stay on the operator's deployment disk rather than being redistributed in Avero's public source repository. The import script validates the expected 65 source IDs and rejects files above 256 KiB.

## Discord display limitations

Discord does not allow arbitrary GIF files to be used as inline message glyphs or button emojis. Inline animated icons must be uploaded as animated custom emojis to a server where Avero can access them. The bot's existing server-emoji resolver can then use those custom emoji IDs. GIF attachments can instead be displayed as media in supported message layouts; they cannot replace every inline emoji position.

The 65 GIFs are 640x640 source files totaling about 30.1 MB before any optional optimization. Keep them out of startup loading paths and load only the icon needed by a response.

## Native emoji use in Avero UI

Use `getFlaticonEmoji("shopping-cart", fallback)` for a specific uploaded Avero emoji. The helper resolves the descriptive Flaticon registry key to its live `avero_*` Discord custom emoji ID and preserves animated markup. Use `getServerEmoji(purpose, fallback)` when a feature should choose among the server's existing semantic aliases.

Use icons only where their meaning fits the UI: wallet icons for currency, keys for vault actions, shields for permissions, and stars or awards for achievements. Countdown digits and music icons should stay in countdown or music features rather than being added to unrelated panels. If a custom emoji is unavailable, the helper returns the supplied fallback instead of emitting broken markup.

## Attribution gate

The supplied ZIP contains numeric filenames only and no author names or per-icon source URLs. Flaticon's free licence requires attribution to each author. The collection page identifies the collection but does not identify the individual creators of these 65 files. Before a public release that includes or uses these assets, populate a private attribution register with each creator's exact name and the matching Flaticon asset page. Do not treat the generic collection URL as a substitute for creator attribution.


## Install as server emojis

After importing the optimized ZIP and deploying the branch, use `/admin emojis action:Status` to inspect the server, then `/admin emojis action:Sync missing emojis` to upload the missing ones. The command requires the operator's Manage Server permission and the bot's Manage Expressions permission. It uploads only missing `avero_*` names, stops if Discord rejects an upload (for example, because the server has no remaining animated emoji slots), and never deletes existing emojis. The command can be run again after server capacity is increased.
