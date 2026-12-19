import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Image } from "@napi-rs/canvas";

const ASSET_DIR = join(dirname(fileURLToPath(import.meta.url)), "assets", "pets");
const imageCache = new Map();
const validSpecies = new Set([
  "dog", "cat", "fox", "wolf", "rabbit", "red_panda", "panda", "bear",
  "raccoon", "deer", "dragon", "phoenix", "unicorn", "gryphon", "owl",
  "penguin", "turtle", "frog", "axolotl", "capybara", "otter", "lion",
  "tiger", "winter_gremlin"
]);

/**
 * Return a synchronously decoded companion image, or null when its optional
 * production asset has not been installed. The Canvas renderer remains the
 * safe fallback so a partial asset deployment cannot break pet commands.
 */
export function getPetArtwork(species) {
  if (!validSpecies.has(species)) return null;
  if (imageCache.has(species)) return imageCache.get(species);
  const path = join(ASSET_DIR, species + ".png");
  if (!existsSync(path)) {
    imageCache.set(species, null);
    return null;
  }

  const image = new Image();
  image.src = readFileSync(path);
  if (!image.width || !image.height) {
    throw new Error("Pet artwork is invalid for species: " + species);
  }
  imageCache.set(species, image);
  return image;
}

export function clearPetArtworkCache() {
  imageCache.clear();
}
