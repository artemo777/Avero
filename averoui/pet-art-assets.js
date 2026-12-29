import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Image } from "@napi-rs/canvas";
import AdmZip from "adm-zip";

const ASSET_DIR = join(dirname(fileURLToPath(import.meta.url)), "assets", "pets");
const ZIP_PATH = join(ASSET_DIR, "avero-pet-artwork-pack.zip");
const imageCache = new Map();
let archive;
let archiveLoadAttempted = false;
const validSpecies = new Set([
  "dog", "cat", "fox", "wolf", "rabbit", "red_panda", "panda", "bear",
  "raccoon", "deer", "dragon", "phoenix", "unicorn", "gryphon", "owl",
  "penguin", "turtle", "frog", "axolotl", "capybara", "otter", "lion",
  "tiger", "winter_gremlin"
]);

function getArchivedArtwork(species) {
  if (!existsSync(ZIP_PATH)) return null;

  try {
    if (!archiveLoadAttempted) {
      archiveLoadAttempted = true;
      archive = new AdmZip(ZIP_PATH);
    }
    if (!archive) return null;

    // Match by filename so both flat ZIPs and ZIPs containing a pet-assets/
    // directory work without requiring extraction on the hosting panel.
    const entry = archive.getEntries().find((item) =>
      !item.isDirectory && item.entryName.split("/").at(-1) === species + ".png"
    );
    return entry ? entry.getData() : null;
  } catch {
    // The existing Canvas renderer remains available if the optional ZIP is
    // missing, incomplete, or not a valid archive.
    return null;
  }
}

/**
 * Return a synchronously decoded companion image, or null when its optional
 * production asset has not been installed. Supports individual PNG files or
 * the uploaded artwork ZIP; Canvas remains the safe fallback.
 */
export function getPetArtwork(species) {
  if (!validSpecies.has(species)) return null;
  if (imageCache.has(species)) return imageCache.get(species);

  const path = join(ASSET_DIR, species + ".png");
  const data = existsSync(path) ? readFileSync(path) : getArchivedArtwork(species);
  if (!data) {
    imageCache.set(species, null);
    return null;
  }

  try {
    const image = new Image();
    image.src = data;
    if (!image.width || !image.height) {
      // Optional artwork bundles may contain a corrupt or unsupported image.
      // Keep the built-in Canvas illustration available instead of failing
      // the entire /pet command.
      imageCache.set(species, null);
      return null;
    }
    imageCache.set(species, image);
    return image;
  } catch {
    imageCache.set(species, null);
    return null;
  }
}

export function clearPetArtworkCache() {
  imageCache.clear();
  archive = undefined;
  archiveLoadAttempted = false;
}
