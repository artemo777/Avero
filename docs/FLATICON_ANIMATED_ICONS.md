# Flaticon animated icon integration

Avero's maintainer supplied a ZIP containing 65 numeric GIF files from Flaticon. The files are mapped to descriptive names in `averoui/flaticon-icons.js`.

## Import locally

Place the ZIP on the bot host, then run:

```bash
npm run assets:import-flaticon -- /path/to/icons.zip
```

This writes the GIFs to `assets/flaticon/`, which is deliberately git-ignored. The binary assets therefore stay on the operator's deployment disk rather than being redistributed in Avero's public source repository. The import script validates the expected 65 source IDs and gives each file a stable descriptive name.

## Discord display limitations

Discord does not allow arbitrary GIF files to be used as inline message glyphs or button emojis. Inline animated icons must be uploaded as animated custom emojis to a server where Avero can access them. The bot's existing server-emoji resolver can then use those custom emoji IDs. GIF attachments can instead be displayed as media in supported message layouts; they cannot replace every inline emoji position.

The 65 GIFs are 640x640 source files totaling about 30.1 MB before any optional optimization. Keep them out of startup loading paths and load only the icon needed by a response.

## Attribution gate

The supplied ZIP contains numeric filenames only and no author names or per-icon source URLs. Flaticon's free licence requires attribution to each author. The collection page identifies the collection but does not identify the individual creators of these 65 files. Before a public release that includes or uses these assets, populate a private attribution register with each creator's exact name and the matching Flaticon asset page. Do not treat the generic collection URL as a substitute for creator attribution.
