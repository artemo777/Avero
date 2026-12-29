import { createCanvas } from "@napi-rs/canvas";

export const PATTERN_SYMBOLS = Object.freeze(["◆", "●", "▲", "★"]);
const COLORS = Object.freeze(["#8b7cff", "#42c7a5", "#5aa9ff", "#ffb454"]);

export function createPatternSequence(length, random = Math.random) {
  if (!Number.isInteger(length) || length < 2 || length > 30) throw new RangeError("Pattern length must be from 2 to 30.");
  return Array.from({ length }, () => Math.min(PATTERN_SYMBOLS.length - 1, Math.floor(random() * PATTERN_SYMBOLS.length)));
}

export function checkPatternChoice(sequence, choice) {
  return Array.isArray(sequence) && sequence.length >= 2 &&
    sequence.every((value) => Number.isInteger(value) && value >= 0 && value < PATTERN_SYMBOLS.length) &&
    Number.isInteger(choice) && choice === sequence.at(-1);
}

export function renderPatternCard(sequence, round) {
  if (!Array.isArray(sequence) || sequence.length < 2 || sequence.length > 30) throw new RangeError("Invalid pattern sequence.");
  const width = Math.min(1100, Math.max(520, sequence.length * 112 + 80));
  const canvas = createCanvas(width, 250);
  const ctx = canvas.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, width, 250);
  bg.addColorStop(0, "#17152b");
  bg.addColorStop(1, "#252044");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, 250);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 26px sans-serif";
  ctx.fillText("PATTERN FORGE", 34, 48);
  ctx.fillStyle = "#b9b3d6";
  ctx.font = "16px sans-serif";
  ctx.fillText("Memorize the sequence • Round " + round, 36, 76);
  const visible = sequence.slice(0, -1);
  const gap = 12;
  const tile = Math.min(76, Math.floor((width - 72 - gap * (visible.length - 1)) / visible.length));
  const total = visible.length * tile + (visible.length - 1) * gap;
  const start = (width - total) / 2;
  visible.forEach((symbol, index) => {
    const x = start + index * (tile + gap);
    const y = 112;
    ctx.fillStyle = "rgba(255,255,255,0.09)";
    ctx.beginPath();
    ctx.roundRect(x, y, tile, tile, 14);
    ctx.fill();
    ctx.fillStyle = COLORS[symbol];
    ctx.font = "700 " + Math.floor(tile * 0.58) + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(PATTERN_SYMBOLS[symbol], x + tile / 2, y + tile / 2 + 1);
  });
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#b9b3d6";
  ctx.font = "14px sans-serif";
  ctx.fillText("Which symbol comes next?", 36, 222);
  return canvas.toBuffer("image/png");
}
