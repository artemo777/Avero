import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, copyFile, rm, writeFile, stat } from "node:fs/promises";
import os from "node:os";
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
const temp = await mkdtemp(path.join(os.tmpdir(), "avero-flaticon-"));
try {
  const names = execFileSync("unzip", ["-Z1", path.resolve(zipPath)], { encoding: "utf8" })
    .split(String.fromCharCode(10)).map((name) => name.replaceAll(String.fromCharCode(13), "")).filter(Boolean);
  const bySourceId = new Map(Object.entries(FLATICON_ICONS).map(([name, item]) => [item.sourceId + ".gif", item]));
  const allowed = names.filter((name) => {
    const base = path.basename(name);
    return base.endsWith(".gif") && /^[0-9]+$/.test(base.slice(0, -4));
  });
  if (!allowed.length) throw new Error("The ZIP contains no numeric GIF files.");
  await mkdir(destination, { recursive: true });
  execFileSync("unzip", ["-oq", path.resolve(zipPath), "-d", temp]);
  let imported = 0;
  for (const archiveName of allowed) {
    const item = bySourceId.get(path.basename(archiveName));
    if (!item) continue;
    const sourcePath = path.join(temp, archiveName);
    const fileSize = (await stat(sourcePath)).size;
    if (fileSize > 256 * 1024) {
      throw new Error(path.basename(archiveName) + " is " + fileSize + " bytes; animated server emoji files must be optimized to 256 KiB or less before import.");
    }
    await copyFile(sourcePath, path.join(destination, item.filename));
    imported += 1;
  }
  if (imported !== Object.keys(FLATICON_ICONS).length) {
    throw new Error("Imported " + imported + " of " + Object.keys(FLATICON_ICONS).length + " mapped icons. Check that this is the expected Flaticon ZIP.");
  }
  const lines = [
    "Avero local Flaticon animated icons",
    "Source collection: https://www.flaticon.com/animated-icons-most-downloaded",
    "Free downloads require attribution to each individual author. The ZIP supplied to this importer did not contain author metadata.",
    "Do not publish or redistribute these GIF files in the public source repository. Add verified author names and per-icon source URLs to the project's private attribution register before public release."
  ];
  await writeFile(path.join(destination, "README.txt"), lines.join(String.fromCharCode(10)) + String.fromCharCode(10));
  console.log("Imported " + imported + " animated icons into " + destination);
  console.log("The files are local-only and are not committed to Git.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
