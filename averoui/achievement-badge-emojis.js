import { createCanvas, loadImage } from "@napi-rs/canvas";
import { loadRegisteredAsset } from "./asset-loader.js";

let badgeSheetPromise;
export async function renderAchievementBadgeIcon(index, size = 64) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= 25) {
    throw new RangeError("Achievement badge index must be from 0 to 24.");
  }
  if (!Number.isSafeInteger(size) || size < 16 || size > 512) {
    throw new RangeError("Achievement badge PNG size must be from 16 to 512.");
  }
  badgeSheetPromise ??= loadRegisteredAsset("achievement-badge-sheet").then((source) => loadImage(source));
  const image = await badgeSheetPromise;
  const canvas = createCanvas(size, size);
  const context = canvas.getContext("2d");
  context.drawImage(image, (index % 5) * 128, Math.floor(index / 5) * 128, 128, 128, 0, 0, size, size);
  return canvas.toBuffer("image/png");
}
