import { createCanvas } from "@napi-rs/canvas";
import { PET_ITEMS } from "../src/db/pet-repository.js";

const PALETTES = Object.freeze({
  dog: { fur: "#c98f62", light: "#f0c99e", dark: "#80543b", ear: "#9b6849" },
  cat: { fur: "#8e99b1", light: "#d8ddeb", dark: "#59647b", ear: "#d88da6" }
});
const ITEM_COLORS = Object.freeze({
  blue_collar: "#63a9ff", rose_bow: "#f28eae", cozy_scarf: "#d59b61",
  star_crown: "#f3ca63", mint_hoodie: "#71d4b8", royal_cape: "#9a7ce8"
});
function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function statBar(ctx, x, y, label, value, color) {
  ctx.font = "700 17px sans-serif";
  ctx.fillStyle = "#dce2f2";
  ctx.fillText(label, x, y);
  ctx.textAlign = "right";
  ctx.fillStyle = "#aab5ca";
  ctx.fillText(value + "%", x + 250, y);
  ctx.textAlign = "left";
  rounded(ctx, x, y + 10, 250, 13, 7);
  ctx.fillStyle = "#30394c";
  ctx.fill();
  rounded(ctx, x, y + 10, Math.max(8, 250 * value / 100), 13, 7);
  ctx.fillStyle = color;
  ctx.fill();
}
function drawPet(ctx, pet, centerX, centerY) {
  const palette = PALETTES[pet.species] ?? PALETTES.dog;
  const equipped = Array.isArray(pet.equippedItems) ? pet.equippedItems : [];
  const itemFor = (slot) => PET_ITEMS.find((item) => item.id === equipped.find((entry) => entry?.slot === slot)?.itemId);
  const bodyItem = itemFor("body"), neckItem = itemFor("neck") ?? itemFor("collar"), headItem = itemFor("head");
  // Soft shadow and tail.
  ctx.fillStyle = "rgba(12,18,30,0.22)";
  ctx.beginPath(); ctx.ellipse(centerX, centerY + 165, 155, 22, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = palette.dark; ctx.lineWidth = 28; ctx.lineCap = "round";
  ctx.beginPath();
  if (pet.species === "cat") {
    ctx.moveTo(centerX + 102, centerY + 70); ctx.bezierCurveTo(centerX + 220, centerY + 35, centerX + 190, centerY - 80, centerX + 125, centerY - 55);
  } else {
    ctx.moveTo(centerX + 105, centerY + 80); ctx.bezierCurveTo(centerX + 190, centerY + 105, centerX + 205, centerY + 20, centerX + 160, centerY + 5);
  }
  ctx.stroke();
  // Body.
  ctx.fillStyle = palette.fur;
  ctx.beginPath(); ctx.ellipse(centerX, centerY + 75, 120, 105, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = palette.light;
  ctx.beginPath(); ctx.ellipse(centerX - 5, centerY + 90, 68, 78, 0, 0, Math.PI * 2); ctx.fill();
  // Legs and paws.
  for (const dx of [-70, 55]) {
    rounded(ctx, centerX + dx, centerY + 105, 45, 80, 18);
    ctx.fillStyle = palette.fur; ctx.fill();
    ctx.fillStyle = palette.light;
    ctx.beginPath(); ctx.ellipse(centerX + dx + 22, centerY + 181, 27, 13, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Ears and head.
  ctx.fillStyle = palette.fur;
  ctx.beginPath();
  if (pet.species === "cat") {
    ctx.moveTo(centerX - 90, centerY - 100); ctx.lineTo(centerX - 75, centerY - 215); ctx.lineTo(centerX - 5, centerY - 135);
    ctx.moveTo(centerX + 20, centerY - 135); ctx.lineTo(centerX + 90, centerY - 215); ctx.lineTo(centerX + 100, centerY - 95);
  } else {
    ctx.ellipse(centerX - 92, centerY - 100, 34, 68, -0.5, 0, Math.PI * 2);
    ctx.ellipse(centerX + 92, centerY - 100, 34, 68, 0.5, 0, Math.PI * 2);
  }
  ctx.fill();
  if (pet.species === "cat") {
    ctx.fillStyle = palette.ear;
    ctx.beginPath();
    ctx.moveTo(centerX - 76, centerY - 125); ctx.lineTo(centerX - 69, centerY - 188); ctx.lineTo(centerX - 30, centerY - 137);
    ctx.moveTo(centerX + 42, centerY - 137); ctx.lineTo(centerX + 79, centerY - 188); ctx.lineTo(centerX + 82, centerY - 125);
    ctx.fill();
  }
  ctx.fillStyle = palette.fur;
  ctx.beginPath(); ctx.ellipse(centerX, centerY - 90, 112, 105, 0, 0, Math.PI * 2); ctx.fill();
  // Face markings and eyes.
  ctx.fillStyle = palette.light;
  ctx.beginPath(); ctx.ellipse(centerX, centerY - 38, 63, 38, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#273044";
  for (const dx of [-42, 42]) {
    ctx.beginPath(); ctx.ellipse(centerX + dx, centerY - 102, 9, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(centerX + dx + 2, centerY - 107, 3, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#273044";
  }
  ctx.fillStyle = pet.species === "cat" ? "#d88da6" : "#55443d";
  ctx.beginPath(); ctx.moveTo(centerX - 10, centerY - 52); ctx.quadraticCurveTo(centerX, centerY - 64, centerX + 10, centerY - 52); ctx.quadraticCurveTo(centerX, centerY - 39, centerX - 10, centerY - 52); ctx.fill();
  ctx.strokeStyle = "#55443d"; ctx.lineWidth = 3; ctx.beginPath();
  ctx.moveTo(centerX, centerY - 42); ctx.lineTo(centerX, centerY - 30);
  ctx.moveTo(centerX, centerY - 30); ctx.quadraticCurveTo(centerX - 10, centerY - 20, centerX - 20, centerY - 29);
  ctx.moveTo(centerX, centerY - 30); ctx.quadraticCurveTo(centerX + 10, centerY - 20, centerX + 20, centerY - 29); ctx.stroke();
  // Outfit overlays are drawn after the pet so they remain visible.
  if (bodyItem) {
    ctx.fillStyle = ITEM_COLORS[bodyItem.id];
    ctx.beginPath(); ctx.ellipse(centerX, centerY + 65, 92, 63, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    rounded(ctx, centerX - 40, centerY + 35, 80, 18, 9); ctx.fill();
  }
  if (neckItem) {
    ctx.fillStyle = ITEM_COLORS[neckItem.id];
    ctx.beginPath(); ctx.moveTo(centerX - 55, centerY - 2); ctx.lineTo(centerX + 55, centerY - 2); ctx.lineTo(centerX + 40, centerY + 23); ctx.lineTo(centerX - 40, centerY + 23); ctx.closePath(); ctx.fill();
    if (neckItem.id === "rose_bow") {
      ctx.beginPath(); ctx.moveTo(centerX, centerY + 7); ctx.lineTo(centerX - 23, centerY - 6); ctx.lineTo(centerX - 20, centerY + 20); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(centerX, centerY + 7); ctx.lineTo(centerX + 23, centerY - 6); ctx.lineTo(centerX + 20, centerY + 20); ctx.closePath(); ctx.fill();
    }
  }
  if (headItem) {
    ctx.fillStyle = ITEM_COLORS[headItem.id];
    rounded(ctx, centerX - 42, centerY - 205, 84, 19, 8); ctx.fill();
    rounded(ctx, centerX - 26, centerY - 242, 52, 42, 10); ctx.fill();
    ctx.fillStyle = "#fff1bd"; ctx.beginPath(); ctx.arc(centerX, centerY - 239, 8, 0, Math.PI * 2); ctx.fill();
  }
}
export async function renderPetCard(pet) {
  const canvas = createCanvas(960, 600);
  const ctx = canvas.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, 960, 600);
  bg.addColorStop(0, "#19283b"); bg.addColorStop(0.55, "#33415b"); bg.addColorStop(1, "#1c2940");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 960, 600);
  ctx.fillStyle = "rgba(160,190,220,0.08)";
  for (let i = 0; i < 16; i++) { ctx.beginPath(); ctx.arc((i * 137) % 960, (i * 83) % 470, 20 + (i % 4) * 12, 0, Math.PI * 2); ctx.fill(); }
  rounded(ctx, 22, 22, 916, 556, 28); ctx.strokeStyle = "rgba(255,255,255,0.14)"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#c5d4eb"; ctx.font = "700 19px sans-serif"; ctx.fillText("AVERO PET CLUB", 58, 68);
  ctx.fillStyle = "#ffffff"; ctx.font = "800 42px sans-serif"; ctx.fillText(pet.name, 58, 126);
  ctx.fillStyle = "#aebbd0"; ctx.font = "600 19px sans-serif"; ctx.fillText((pet.species === "cat" ? "CAT" : "DOG") + "  ·  LEVEL " + pet.level, 60, 160);
  drawPet(ctx, pet, 340, 365);
  ctx.fillStyle = "#e7edf7"; ctx.font = "700 23px sans-serif"; ctx.fillText("PET STATUS", 650, 200);
  statBar(ctx, 650, 245, "Hunger", pet.hunger, "#efb96d");
  statBar(ctx, 650, 315, "Happiness", pet.happiness, "#e88eae");
  statBar(ctx, 650, 385, "Energy", pet.energy, "#78cdb5");
  ctx.fillStyle = "#aebbd0"; ctx.font = "600 16px sans-serif";
  ctx.fillText("XP  " + pet.xp + " / " + pet.level * 100, 650, 460);
  rounded(ctx, 650, 480, 250, 12, 6); ctx.fillStyle = "#30394c"; ctx.fill();
  rounded(ctx, 650, 480, Math.max(4, 250 * pet.xp / (pet.level * 100)), 12, 6); ctx.fillStyle = "#9d8aff"; ctx.fill();
  ctx.fillStyle = "#aebbd0"; ctx.font = "500 15px sans-serif"; ctx.fillText("Needs gently change over time. Visit to care for your pet.", 58, 548);
  return canvas.toBuffer("image/png");
}
