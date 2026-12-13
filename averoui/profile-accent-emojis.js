import { createCanvas, loadImage } from "@napi-rs/canvas";
import { loadRegisteredAsset } from "./asset-loader.js";

export const PROFILE_ACCENT_PRESETS = Object.freeze([
  "aurora", "glacier", "ember", "orchid", "verdant", "solar",
  "amethyst", "ocean", "rose", "cobalt", "mint", "gold",
  "twilight", "frost", "coral", "jade", "violet", "crimson",
  "sky", "champagne", "lagoon", "lavender", "graphite", "pearl"
]);

export async function renderProfileAccentEmoji(index, size = 128) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= PROFILE_ACCENT_PRESETS.length) {
    throw new RangeError("Profile accent index is outside the registered palette.");
  }
  if (!Number.isSafeInteger(size) || size < 16 || size > 512) {
    throw new RangeError("Profile accent emoji size must be from 16 to 512.");
  }
  const source = await loadRegisteredAsset("profile-accent-sheet");
  const image = await loadImage(source);
  const canvas = createCanvas(size, size);
  const context = canvas.getContext("2d");
  const cellSize = 128;
  const x = (index % 6) * cellSize;
  const y = Math.floor(index / 6) * cellSize;
  context.clearRect(0, 0, size, size);
  context.drawImage(image, x, y, cellSize, cellSize, 0, 0, size, size);
  return canvas.toBuffer("image/png");
}
