import AdmZip from "adm-zip";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FLATICON_ICONS } from "../averoui/flaticon-icons.js";

const zipPath = process.argv[2];

if (!zipPath) {
  console.error("Usage: node scripts/import-flaticon-icons.js /path/to/icons.zip");
  process.exit(2);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destination = path.join(root, "assets", "flaticon");

try {
  const zip = new AdmZip(path.resolve(zipPath));
  const bySourceId = new Map(
    Object.values(FLATICON_ICONS).map((item) => [item.sourceId + ".gif", item])
  );
  const filesToWrite = new Map();

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;

    const base = path.basename(entry.entryName);
    if (!base.endsWith(".gif") || !/^[0-9]+$/.test(base.slice(0, -4))) {
      continue;
    }

    const item = bySourceId.get(base);
    if (!item || filesToWrite.has(item.filename)) continue;

    const data = entry.getData();
    if (data.length > 256000) {
      throw new Error(
        base + " is " + data.length +
        " bytes; animated server emoji files must be 256 KiB or less."
      );
    }

    filesToWrite.set(item.filename, data);
  }

  const expected = Object.keys(FLATICON_ICONS).length;
  if (filesToWrite.size !== expected) {
    throw new Error(
      "Found " + filesToWrite.size + " of " + expected +
      " mapped icons. Check that this is the expected Flaticon ZIP."
    );
  }

  await mkdir(destination, { recursive: true });

  for (const [filename, data] of filesToWrite) {
    await writeFile(path.join(destination, filename), data);
  }

  const lines = [
    "Avero local Flaticon animated icons",
    "Source collection: https://www.flaticon.com/animated-icons-most-downloaded",
    "Free downloads require attribution to each individual author. The ZIP supplied to this importer did not contain author metadata.",
    "Do not publish or redistribute these GIF files in the public source repository. Add verified author names and per-icon source URLs to the project's private attribution register before public release."
  ];

  await writeFile(
    path.join(destination, "README.txt"),
    lines.join("\n") + "\n"
  );

  console.log("Imported " + filesToWrite.size + " animated icons into " + destination);
  console.log("The files are local-only and are not committed to Git.");
} catch (error) {
  console.error("Flaticon import failed:", error.message);
  process.exitCode = 1;
}
