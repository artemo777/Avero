import { createCanvas, loadImage } from "@napi-rs/canvas";
import { renderAchievementBadgeIcon } from "./achievement-badge-emojis.js";
import * as gifencModule from "gifenc";

const gifenc = gifencModule.default ?? gifencModule;
const GIFEncoder = gifencModule.GIFEncoder ?? gifenc.GIFEncoder;
const quantize = gifencModule.quantize ?? gifenc.quantize;
const applyPalette = gifencModule.applyPalette ?? gifenc.applyPalette;

const WIDTH = 1200;
const HEIGHT = 620;
const BANNERS = Object.freeze({
  midnight: ["#10131d", "#252b3b", "#151b2b"],
  aurora: ["#102b35", "#244b52", "#182b3b"],
  sunset: ["#38202b", "#653d45", "#28233b"],
  forest: ["#142c27", "#29473a", "#172a2b"],
  ocean: ["#10283b", "#214a68", "#17283d"],
  graphite: ["#17191d", "#30343a", "#1d2026"],
  cobalt: ["#0b1d38", "#174a7a", "#101a32"],
  rose: ["#321d30", "#653a59", "#211b32"],
  ember: ["#351c19", "#75402b", "#211b25"],
  frost: ["#172a3b", "#46677d", "#202a3b"],
  amethyst: ["#180f2e", "#633b83", "#241b42"],
  lagoon: ["#062f38", "#087e8b", "#153b56"],
  volcanic: ["#2b1017", "#a33b2d", "#321b27"],
  royal: ["#17152f", "#59447b", "#211d3c"],
  jade: ["#0b2b25", "#28745a", "#122f34"],
  twilight: ["#171b3b", "#554b85", "#29203f"],
  glacier: ["#102b40", "#5a9bb5", "#20334c"],
  champagne: ["#30231d", "#9a7951", "#3b2b35"]
});

function colorHex(value) {
  return "#" + Math.max(0, Math.min(0xffffff, Number(value) || 0x8b7cff)).toString(16).padStart(6, "0");
}
function cosmeticColor(id, fallback) {
  const hash = [...String(id ?? "")].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  return "hsl(" + (hash % 360) + " 76% 68%)";
}
function rounded(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}
function fitText(ctx, value, maxWidth, startSize, weight = 700) {
  let size = startSize;
  while (size > 16) {
    ctx.font = weight + " " + size + "px sans-serif";
    if (ctx.measureText(value).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}
function drawPill(ctx, x, y, label, accent, width) {
  rounded(ctx, x, y, width, 42, 14);
  ctx.fillStyle = "rgba(255,255,255,0.075)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.font = "700 16px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + width / 2, y + 21, width - 16);
}

export async function renderProfileCard({
  username = "Avero member",
  avatarUrl,
  title = null,
  bio = null,
  accentColor = 0x8b7cff,
  banner = "midnight",
  bannerImage = null,
  frame = null,
  avatarDecoration = null,
  badges = [],
  coins = 0,
  collectionCount = 0,
  gamesPlayed = 0,
  dailyStreak = 0,
  showIdentity = true,
  showBadges = true,
  renderScale = 1
} = {}) {
  const scale = Number.isFinite(renderScale) ? Math.min(1, Math.max(0.1, renderScale)) : 1;
  const canvas = createCanvas(Math.max(1, Math.round(WIDTH * scale)), Math.max(1, Math.round(HEIGHT * scale)));
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const colors = BANNERS[banner] ?? BANNERS.midnight;
  const accent = colorHex(accentColor);
  let customBanner = false;
  if (bannerImage) {
    try {
      const image = await loadImage(Buffer.from(bannerImage));
      if (image.width > 0 && image.height > 0 && image.width <= 4096 && image.height <= 4096) {
        const scale = Math.max(WIDTH / image.width, HEIGHT / image.height);
        const sourceWidth = WIDTH / scale;
        const sourceHeight = HEIGHT / scale;
        ctx.drawImage(image, (image.width - sourceWidth) / 2, (image.height - sourceHeight) / 2,
          sourceWidth, sourceHeight, 0, 0, WIDTH, HEIGHT);
        customBanner = true;
      }
    } catch {
      customBanner = false;
    }
  }
  if (!customBanner) {
    const bg = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
    bg.addColorStop(0, colors[0]);
    bg.addColorStop(0.55, colors[1]);
    bg.addColorStop(1, colors[2]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  } else {
    ctx.fillStyle = "rgba(7,10,16,0.48)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.arc(1030, 90, 260, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.10;
  ctx.beginPath(); ctx.arc(850, 500, 310, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  rounded(ctx, 18, 18, WIDTH - 36, HEIGHT - 36, 34);
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Subtle editorial grid and accent glow details.
  ctx.save();
  ctx.globalAlpha = 0.055;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1;
  for (let x = 88; x < WIDTH - 80; x += 48) { ctx.beginPath(); ctx.moveTo(x, 96); ctx.lineTo(x, HEIGHT - 72); ctx.stroke(); }
  for (let y = 112; y < HEIGHT - 72; y += 48) { ctx.beginPath(); ctx.moveTo(72, y); ctx.lineTo(WIDTH - 72, y); ctx.stroke(); }
  ctx.restore();

  ctx.fillStyle = accent;
  ctx.font = "700 17px sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("AVERO  /  MEMBER PROFILE", 68, 76);

  const avatarX = 170, avatarY = 255, avatarR = 94;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 28;
  ctx.fillStyle = "rgba(8,10,16,0.8)";
  ctx.beginPath(); ctx.arc(avatarX, avatarY, avatarR + 12, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  const frameSeed = [...String(frame ?? "default")].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  const accentGradient = ctx.createLinearGradient(avatarX - avatarR, avatarY - avatarR, avatarX + avatarR, avatarY + avatarR);
  accentGradient.addColorStop(0, "#ffffff");
  accentGradient.addColorStop(0.22, accent);
  accentGradient.addColorStop(0.62, cosmeticColor("accent-mid-" + accent, accent));
  accentGradient.addColorStop(1, accent);
  ctx.strokeStyle = frame ? accentGradient : accent;
  ctx.lineWidth = frame ? 13 : 7;
  ctx.beginPath(); ctx.arc(avatarX, avatarY, avatarR + 8, 0, Math.PI * 2); ctx.stroke();
  if (frame) {
    ctx.save();
    ctx.strokeStyle = accentGradient;
    ctx.fillStyle = accentGradient;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;
    ctx.lineWidth = 3 + (frameSeed % 3);
    const motif = frameSeed % 8;
    if (motif === 0) {
      for (const [sx, sy] of [[-1,-1],[1,-1],[-1,1],[1,1]]) {
        const x = avatarX + sx * 116, y = avatarY + sy * 116;
        ctx.beginPath(); ctx.moveTo(x, y + sy * -18); ctx.lineTo(x, y); ctx.lineTo(x + sx * -18, y); ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, 5 + frameSeed % 4, 0, Math.PI * 2); ctx.fill();
      }
    } else if (motif === 1) {
      for (let ring = 0; ring < 3; ring++) {
        ctx.globalAlpha = 0.8 - ring * 0.18;
        ctx.beginPath(); ctx.ellipse(avatarX, avatarY, 120 + ring * 7, 42 + ring * 5, (frameSeed % 30) * Math.PI / 180, 0, Math.PI * 2); ctx.stroke();
      }
      for (let node = 0; node < 6; node++) {
        const angle = node * Math.PI / 3 + frameSeed * 0.01;
        ctx.beginPath(); ctx.arc(avatarX + Math.cos(angle) * 126, avatarY + Math.sin(angle) * 126, 4 + node % 3, 0, Math.PI * 2); ctx.fill();
      }
    } else if (motif === 2) {
      for (let node = 0; node < 8; node++) {
        const angle = node * Math.PI / 4;
        const x = avatarX + Math.cos(angle) * 126, y = avatarY + Math.sin(angle) * 126;
        ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
        ctx.beginPath(); ctx.moveTo(0,-10); ctx.lineTo(8,0); ctx.lineTo(0,10); ctx.lineTo(-8,0); ctx.closePath(); ctx.stroke();
        ctx.restore();
      }
    } else if (motif === 3) {
      ctx.setLineDash([8 + frameSeed % 8, 5 + frameSeed % 5]);
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(avatarX, avatarY, 124, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      for (let node = 0; node < 4; node++) {
        const angle = node * Math.PI / 2 + Math.PI / 4;
        const x = avatarX + Math.cos(angle) * 126, y = avatarY + Math.sin(angle) * 126;
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
      }
    } else if (motif === 4) {
      for (let node = 0; node < 12; node++) {
        const angle = node * Math.PI / 6;
        const x = avatarX + Math.cos(angle) * 126, y = avatarY + Math.sin(angle) * 126;
        ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
        ctx.beginPath(); ctx.moveTo(-5,-9); ctx.quadraticCurveTo(10,0,-5,9); ctx.quadraticCurveTo(-13,0,-5,-9); ctx.fill();
        ctx.restore();
      }
    } else if (motif === 5) {
      ctx.lineWidth = 2.5;
      for (let turn = 0; turn < 3; turn++) {
        ctx.beginPath();
        for (let step = 0; step <= 80; step++) {
          const angle = step / 80 * Math.PI * 2;
          const radius = 105 + turn * 7 + Math.sin(angle * 5 + frameSeed) * 5;
          const x = avatarX + Math.cos(angle) * radius, y = avatarY + Math.sin(angle) * radius;
          if (step === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (motif === 6) {
      for (let side = 0; side < 4; side++) {
        const angle = side * Math.PI / 2;
        ctx.save(); ctx.translate(avatarX + Math.cos(angle) * 122, avatarY + Math.sin(angle) * 122); ctx.rotate(angle);
        for (let tooth = 0; tooth < 4; tooth++) {
          ctx.beginPath(); ctx.moveTo(-25 + tooth * 16, -10); ctx.lineTo(-17 + tooth * 16, 0); ctx.lineTo(-25 + tooth * 16, 10); ctx.stroke();
        }
        ctx.restore();
      }
    } else {
      for (let node = 0; node < 8; node++) {
        const angle = node * Math.PI / 4;
        const x = avatarX + Math.cos(angle) * 126, y = avatarY + Math.sin(angle) * 126;
        ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
        ctx.beginPath(); ctx.moveTo(0,-14); ctx.lineTo(4,-4); ctx.lineTo(14,0); ctx.lineTo(4,4); ctx.lineTo(0,14); ctx.lineTo(-4,4); ctx.lineTo(-14,0); ctx.lineTo(-4,-4); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  ctx.save();
  ctx.beginPath(); ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2); ctx.clip();
  try {
    if (avatarUrl) {
      const avatar = await loadImage(avatarUrl);
      ctx.drawImage(avatar, avatarX - avatarR, avatarY - avatarR, avatarR * 2, avatarR * 2);
    } else throw new Error("No avatar URL");
  } catch {
    ctx.fillStyle = "#343a49";
    ctx.fillRect(avatarX - avatarR, avatarY - avatarR, avatarR * 2, avatarR * 2);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 70px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(username).slice(0, 1).toUpperCase(), avatarX, avatarY);
  }
  ctx.restore();

  if (avatarDecoration) {
    const decoSeed = [...String(avatarDecoration)].reduce((sum, char) => (sum * 33 + char.charCodeAt(0)) >>> 0, 11);
    ctx.save();
    ctx.strokeStyle = accentGradient;
    ctx.fillStyle = accentGradient;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 5;
    const style = decoSeed % 6;
    if (style === 0) {
      ctx.beginPath(); ctx.ellipse(avatarX, avatarY - 112, 62, 18, -0.12, Math.PI, Math.PI * 2); ctx.stroke();
      for (const side of [-1,1]) { ctx.beginPath(); ctx.arc(avatarX + side * 48, avatarY - 114, 5, 0, Math.PI * 2); ctx.fill(); }
    } else if (style === 1) {
      for (let ring=0; ring<3; ring++) { ctx.globalAlpha=0.8-ring*0.2; ctx.beginPath(); ctx.ellipse(avatarX,avatarY,122+ring*7,112+ring*6,(decoSeed%25)*Math.PI/180,0,Math.PI*2); ctx.stroke(); }
    } else if (style === 2) {
      for (let leaf=0; leaf<8; leaf++) { const angle=leaf*Math.PI/4; const x=avatarX+Math.cos(angle)*119,y=avatarY+Math.sin(angle)*119; ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();ctx.ellipse(0,0,8,17,0,0,Math.PI*2);ctx.fill();ctx.restore(); }
    } else if (style === 3) {
      for (let spark=0;spark<10;spark++) { const angle=spark*Math.PI/5; const x=avatarX+Math.cos(angle)*124,y=avatarY+Math.sin(angle)*124; ctx.beginPath();ctx.moveTo(x-7,y);ctx.lineTo(x+7,y);ctx.moveTo(x,y-7);ctx.lineTo(x,y+7);ctx.stroke(); }
    } else if (style === 4) {
      for (const side of [-1,1]) for (let pixel=0;pixel<5;pixel++) { ctx.globalAlpha=0.9-pixel*0.12;ctx.fillRect(avatarX+side*(104+pixel*7),avatarY-34+pixel*17,10,10); }
    } else {
      for (let petal=0;petal<8;petal++) { const angle=petal*Math.PI/4;const x=avatarX+Math.cos(angle)*120,y=avatarY+Math.sin(angle)*120;ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();ctx.ellipse(0,0,7,18,0,0,Math.PI*2);ctx.stroke();ctx.restore(); }
    }
    ctx.restore();
  }

  const textX = 330;
  if (showIdentity) {
    ctx.fillStyle = "#f7f8fc";
    const safeName = String(username).slice(0, 48);
    const visibleBadges = badges.slice(0, 5);
    const badgeSpace = visibleBadges.length ? visibleBadges.length * 38 + (visibleBadges.length - 1) * 9 + 18 : 0;
    const nameWidth = Math.max(180, WIDTH - textX - 70 - badgeSpace);
    ctx.font = "700 " + fitText(ctx, safeName, nameWidth, 58) + "px sans-serif";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(safeName, textX, 220, nameWidth);
    let badgeX = textX + Math.min(ctx.measureText(safeName).width, nameWidth) + 18;
    for (const badge of visibleBadges) {
      try {
        const png = await renderAchievementBadgeIcon(Number(badge.iconIndex ?? 0), 96);
        const icon = await loadImage(png);
        const iconSize = 38;
        if (badgeX + iconSize <= WIDTH - 70) {
          ctx.save();
          ctx.shadowColor = "rgba(0,0,0,0.3)";
          ctx.shadowBlur = 8;
          ctx.drawImage(icon, badgeX, 178, iconSize, iconSize);
          ctx.restore();
          badgeX += iconSize + 9;
        }
      } catch { /* Missing badge art must never break a profile render. */ }
    }
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.font = "500 23px sans-serif";
    ctx.fillText(title ? String(title).slice(0, 46) : "No title equipped", textX + 2, 264);
  }


  if (bio) {
    rounded(ctx, textX, 294, 786, 88, 18);
    ctx.fillStyle = "rgba(6,10,20,0.54)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.17)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.font = "700 13px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("ABOUT", textX + 20, 320);
    const safeBio = String(bio).replaceAll(String.fromCharCode(10), " ").replaceAll(String.fromCharCode(13), " ").slice(0, 120);
    const words = safeBio.split(/\s+/);
    const lines = [];
    let line = "";
    ctx.font = "600 21px sans-serif";
    for (const word of words) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width > 735 && line) { lines.push(line); line = word; }
      else line = next;
      if (lines.length === 1) break;
    }
    if (line && lines.length < 2) lines.push(line);
    ctx.fillStyle = "#f5f7ff";
    ctx.font = "600 21px sans-serif";
    lines.slice(0,2).forEach((value,index)=>ctx.fillText(value,textX+20,350+index*25,735));
  }

  // Compact premium stat tiles with clear hierarchy.
  const statY = 405;
  const statItems = [
    { label: "COINS", value: Number(coins).toLocaleString("en-US"), icon: "◆" },
    { label: "COLLECTIBLES", value: String(collectionCount), icon: "✦" },
    { label: "GAMES PLAYED", value: Number(gamesPlayed).toLocaleString("en-US"), icon: "◈" },
    { label: "DAILY STREAK", value: String(dailyStreak) + " days", icon: "↗" }
  ];
  statItems.forEach((item, index) => {
    const x = textX + index * 202;
    rounded(ctx, x, statY, 184, 84, 18);
    ctx.fillStyle = "rgba(7,11,21,0.64)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.font = "700 19px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(item.icon, x + 16, statY + 25);
    ctx.fillStyle = "rgba(255,255,255,0.76)";
    ctx.font = "700 12px sans-serif";
    ctx.fillText(item.label, x + 44, statY + 25);
    ctx.fillStyle = "#f7f8fc";
    ctx.font = "700 23px sans-serif";
    ctx.fillText(item.value, x + 16, statY + 60, 152);
  });

  if (showBadges) {
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.font = "700 15px sans-serif";
    ctx.fillText("BADGE SHOWCASE", 68, 505);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(68, 514, WIDTH - 136, 1);
    const visibleBadges = badges.slice(0, 5);
    if (!visibleBadges.length) {
      ctx.fillStyle = "rgba(255,255,255,0.48)";
      ctx.font = "500 17px sans-serif";
      ctx.fillText("No badges showcased yet", 68, 548);
    } else {
      for (let index = 0; index < visibleBadges.length; index += 1) {
        const badge = visibleBadges[index];
        const x = 68 + index * 214;
        rounded(ctx, x, 526, 198, 52, 14);
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.13)";
        ctx.stroke();
        try {
          const png = await renderAchievementBadgeIcon(Number(badge.iconIndex ?? 0), 72);
          const icon = await loadImage(png);
          ctx.drawImage(icon, x + 10, 532, 40, 40);
        } catch { /* Missing badge art must never break a profile render. */ }
        ctx.font = "600 16px sans-serif";
        ctx.fillStyle = "#f5f6fa";
        ctx.textBaseline = "middle";
        ctx.fillText(String(badge.name).slice(0, 18), x + 58, 552, 128);
      }
    }
  }

  // Profile frames now wrap the full card, not the avatar ring.
  if (frame) {
    const frameColor = accentGradient;
    ctx.save();
    ctx.strokeStyle = frameColor;
    ctx.lineWidth = 8;
    rounded(ctx, 24, 24, WIDTH - 48, HEIGHT - 48, 30);
    ctx.stroke();
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 2;
    rounded(ctx, 38, 38, WIDTH - 76, HEIGHT - 76, 24);
    ctx.stroke();
    ctx.restore();
  }

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,255,255,0.36)";
  ctx.font = "600 14px sans-serif";
  ctx.fillText("PLAY  /  EARN  /  COLLECT", WIDTH - 66, HEIGHT - 44);
  return canvas.toBuffer("image/png");
}

export const PROFILE_BANNERS = Object.freeze(Object.keys(BANNERS));


export async function renderAnimatedProfileCard(options = {}) {
  const base = await renderProfileCard(options);
  const image = await loadImage(base);
  const frameId = options.frame ?? options.avatarDecoration ?? "starlight_frame";
  const accent = colorHex(options.accentColor);
  const encoder = GIFEncoder();
  const frames = Number.isSafeInteger(options.previewFrames) ? Math.min(8, Math.max(2, options.previewFrames)) : 8;
  const gifWidth = 600, gifHeight = 310;
  const renderScale = Number.isFinite(options.renderScale) ? Math.min(1, Math.max(0.35, options.renderScale)) : 1;
  const outputWidth = Math.round(gifWidth * renderScale);
  const outputHeight = Math.round(gifHeight * renderScale);
  for (let frameIndex = 0; frameIndex < frames; frameIndex++) {
    const canvas = createCanvas(outputWidth, outputHeight);
    const ctx = canvas.getContext("2d");
    ctx.scale(renderScale, renderScale);
    ctx.drawImage(image, 0, 0, gifWidth, gifHeight);
    const phase = frameIndex / frames * Math.PI * 2;
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.4 + 0.45 * ((Math.sin(phase) + 1) / 2);
    ctx.lineWidth = 3;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;
    rounded(ctx, 12, 12, gifWidth - 24, gifHeight - 24, 15);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = accent;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.9;
    if (frameId === "solar_flare_frame") {
      for (let ray = 0; ray < 16; ray++) {
        const point = (ray + frameIndex * 2) % 16;
        const edge = Math.floor(point / 4);
        const offset = point % 4;
        let x, y, dx, dy;
        if (edge === 0) { x = 55 + offset * 163; y = 22; dx = 0; dy = -1; }
        else if (edge === 1) { x = 578; y = 48 + offset * 71; dx = 1; dy = 0; }
        else if (edge === 2) { x = 545 - offset * 163; y = 288; dx = 0; dy = 1; }
        else { x = 22; y = 262 - offset * 71; dx = -1; dy = 0; }
        ctx.globalAlpha = 0.35 + (ray % 2) * 0.25;
        ctx.beginPath(); ctx.moveTo(x - dx * 2, y - dy * 2); ctx.lineTo(x + dx * 9, y + dy * 9); ctx.stroke();
      }
    } else if (frameId === "deepsea_frame") {
      for (let wave = 0; wave < 3; wave++) {
        ctx.globalAlpha = 0.25 + wave * 0.14;
        rounded(ctx, 18 + wave * 5, 18 + wave * 5, gifWidth - 36 - wave * 10, gifHeight - 36 - wave * 10, 18 + wave * 2);
        ctx.stroke();
      }
      for (let bubble = 0; bubble < 9; bubble++) {
        const x = bubble % 2 ? 25 : gifWidth - 25;
        const y = 38 + ((frameIndex * 12 + bubble * 27) % 234);
        ctx.globalAlpha = 0.35 + (bubble % 3) * 0.18;
        ctx.beginPath(); ctx.arc(x, y, 2 + bubble % 3, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (frameId === "circuit_pulse_frame") {
      ctx.globalAlpha = 0.85;
      for (let lane = 0; lane < 4; lane++) {
        const topY = 22 + lane * 8;
        const bottomY = gifHeight - 22 - lane * 8;
        ctx.beginPath(); ctx.moveTo(20, topY); ctx.lineTo(72, topY); ctx.lineTo(88, topY + 8); ctx.lineTo(142, topY + 8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(gifWidth - 20, bottomY); ctx.lineTo(gifWidth - 72, bottomY); ctx.lineTo(gifWidth - 88, bottomY - 8); ctx.lineTo(gifWidth - 142, bottomY - 8); ctx.stroke();
        const pulseX = 20 + ((frameIndex * 54 + lane * 97) % 160);
        ctx.beginPath(); ctx.arc(pulseX, topY, 4, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(gifWidth - pulseX, bottomY, 4, 0, Math.PI * 2); ctx.fill();
      }
    } else if (frameId === "rose_gold_frame") {
      ctx.globalAlpha = 0.9;
      rounded(ctx, 17, 17, gifWidth - 34, gifHeight - 34, 19);
      ctx.stroke();
      ctx.globalAlpha = 0.45;
      rounded(ctx, 23, 23, gifWidth - 46, gifHeight - 46, 15);
      ctx.stroke();
      for (let sparkle = 0; sparkle < 8; sparkle++) {
        const x = 22 + ((sparkle * 73 + frameIndex * 19) % (gifWidth - 44));
        const y = sparkle % 2 ? 22 : gifHeight - 22;
        ctx.globalAlpha = 0.3 + Math.abs(Math.sin(phase + sparkle)) * 0.7;
        ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 5); ctx.stroke();
      }
    } else if (frameId === "aurora_frame") {
      for (let band = 0; band < 4; band++) {
        const x = ((frameIndex * 42 + band * 145) % (gifWidth + 100)) - 50;
        ctx.globalAlpha = 0.16 + band * 0.045;
        ctx.fillRect(x, 15, 34, gifHeight - 30);
      }
    } else if (frameId === "prism_crown" || frameId === "paper_crown") {
      const crownY = frameId === "prism_crown" ? 22 : 27;
      ctx.beginPath();
      ctx.moveTo(250, crownY + 28); ctx.lineTo(258, crownY); ctx.lineTo(275, crownY + 18);
      ctx.lineTo(300, crownY - 5); ctx.lineTo(325, crownY + 18); ctx.lineTo(342, crownY);
      ctx.lineTo(350, crownY + 28); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.beginPath(); ctx.arc(300, crownY + 12, 5 + Math.sin(phase) * 1.5, 0, Math.PI * 2); ctx.fill();
    } else if (frameId === "moonlit_token") {
      ctx.beginPath();
      ctx.arc(548, 58, 18, -Math.PI / 2, Math.PI / 2);
      ctx.quadraticCurveTo(534, 58, 548, 40);
      ctx.fill();
      for (let i = 0; i < 5; i++) { ctx.globalAlpha = 0.35 + Math.abs(Math.sin(phase + i)) * 0.6; ctx.fillRect(480 + i * 18, 35 + (i % 2) * 12, 3, 3); }
    } else if (frameId === "nebula_cape" || frameId === "cobalt_frame" || frameId === "starlight_frame" || frameId === "frost_frame") {
      ctx.globalAlpha = 0.8;
      ctx.beginPath(); ctx.ellipse(300, 155, 215 + Math.sin(phase) * 12, 112 + Math.cos(phase) * 8, phase * 0.24, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const angle = phase + i * Math.PI / 4;
        const x = 300 + Math.cos(angle) * 215, y = 155 + Math.sin(angle) * 112;
        ctx.globalAlpha = 0.45 + Math.abs(Math.sin(phase + i)) * 0.5;
        ctx.beginPath(); ctx.arc(x, y, frameId === "frost_frame" ? 3 : 4, 0, Math.PI * 2); ctx.fill();
      }
    } else if (frameId === "comet_trail") {
      const x = 28 + ((frameIndex * 72) % (gifWidth - 56));
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(x - 58, 42); ctx.lineTo(x + 12, 42); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + 12, 42, 5, 0, Math.PI * 2); ctx.fill();
    } else if (frameId === "pixel_cape" || frameId === "blueprint_frame" || frameId === "mono_frame") {
      ctx.globalAlpha = 0.8;
      for (let p = 0; p < 12; p++) {
        const x = 20 + ((p * 47 + frameIndex * 9) % (gifWidth - 40));
        const y = p % 2 ? 18 : gifHeight - 24;
        ctx.fillRect(x, y, frameId === "blueprint_frame" ? 10 : 5, frameId === "blueprint_frame" ? 2 : 5);
      }
      if (frameId === "blueprint_frame") {
        for (const [x, y, dx, dy] of [[22,22,1,1],[gifWidth-22,22,-1,1],[22,gifHeight-22,1,-1],[gifWidth-22,gifHeight-22,-1,-1]]) {
          ctx.beginPath(); ctx.moveTo(x,y+dy*24); ctx.lineTo(x,y); ctx.lineTo(x+dx*24,y); ctx.stroke();
        }
      }
    } else if (frameId === "cloud_specs") {
      for (const [x,y] of [[34,42],[566,42],[34,268],[566,268]]) {
        ctx.globalAlpha = 0.55 + Math.sin(phase) * 0.15;
        for (let i=0;i<3;i++) { ctx.beginPath(); ctx.arc(x + (i-1)*8,y + (i%2)*-5,7,0,Math.PI*2); ctx.fill(); }
      }
    } else if (frameId === "mossy_mug" || frameId === "ember_frame" || frameId === "chibi_frame") {
      for (let p = 0; p < 8; p++) {
        const x = 30 + ((p * 71 + frameIndex * 13) % (gifWidth - 60));
        const y = 28 + ((p * 37 + frameIndex * 9) % (gifHeight - 56));
        ctx.globalAlpha = 0.45 + Math.abs(Math.sin(phase + p)) * 0.5;
        if (frameId === "mossy_mug") { ctx.save(); ctx.translate(x,y); ctx.rotate(phase+p); ctx.beginPath(); ctx.ellipse(0,0,4,8,0,0,Math.PI*2); ctx.fill(); ctx.restore(); }
        else if (frameId === "ember_frame") { ctx.beginPath(); ctx.moveTo(x,y+7); ctx.quadraticCurveTo(x-7,y-2,x,y-9); ctx.quadraticCurveTo(x+7,y-2,x,y+7); ctx.fill(); }
        else { ctx.beginPath(); ctx.arc(x,y,3,0,Math.PI*2); ctx.fill(); ctx.fillRect(x-1,y-7,2,2); }
      }
    } else if (frameId === "halo_ring" || frameId === "orbit_spark" || frameId === "pixel_wings") {
      ctx.globalAlpha = 0.75;
      if (frameId === "halo_ring") { ctx.beginPath(); ctx.ellipse(86, 75, 38 + Math.sin(phase)*3, 10, -0.12, 0, Math.PI*2); ctx.stroke(); }
      else for (let i=0;i<6;i++) {
        const x = 86 + Math.cos(phase+i*Math.PI/3)*52, y = 155 + Math.sin(phase+i*Math.PI/3)*42;
        if (frameId === "pixel_wings") ctx.fillRect(x, y, 5, 5);
        else { ctx.beginPath(); ctx.arc(x,y,3,0,Math.PI*2); ctx.fill(); }
      }
    } else {
      const seed = [...String(frameId)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
      ctx.globalAlpha = 0.55 + Math.abs(Math.sin(phase + seed)) * 0.35;
      ctx.lineWidth = 2 + (seed % 3);
      for (let i = 0; i < 8; i++) {
        const t = phase + i * Math.PI / 4 + seed;
        const x = 300 + Math.cos(t) * (220 + (seed % 17));
        const y = 155 + Math.sin(t) * (112 + (seed % 11));
        ctx.beginPath();
        if (seed % 2) {
          ctx.moveTo(x - 5, y); ctx.lineTo(x, y - 7); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 7); ctx.closePath();
        } else {
          ctx.arc(x, y, 3 + (seed % 4), 0, Math.PI * 2);
        }
        ctx.stroke();
      }
    }
    if (options.frame && options.avatarDecoration) {
      const decorationColor = accent;
      ctx.save();
      ctx.strokeStyle = decorationColor;
      ctx.fillStyle = decorationColor;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.8;
      if (options.avatarDecoration === "halo_ring") {
        ctx.beginPath();
        ctx.ellipse(86, 75, 38 + Math.sin(phase) * 3, 10, -0.12, 0, Math.PI * 2);
        ctx.stroke();
      } else if (options.avatarDecoration === "orbit_spark") {
        for (let i = 0; i < 6; i++) {
          const angle = phase + i * Math.PI / 3;
          ctx.beginPath();
          ctx.arc(86 + Math.cos(angle) * 52, 155 + Math.sin(angle) * 42, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (options.avatarDecoration === "pixel_wings") {
        for (const side of [-1, 1]) {
          for (let i = 0; i < 3; i++) {
            ctx.globalAlpha = 0.9 - i * 0.2;
            ctx.fillRect(86 + side * (46 + i * 9), 128 + i * 17 + Math.sin(phase + i) * 3, 5, 5);
          }
        }
      } else {
        const seed = [...String(options.avatarDecoration)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
        for (let i = 0; i < 6; i++) {
          const angle = phase + i * Math.PI / 3 + seed;
          const x = 86 + Math.cos(angle) * (48 + seed % 9);
          const y = 155 + Math.sin(angle) * (40 + seed % 7);
          ctx.globalAlpha = 0.35 + Math.abs(Math.sin(phase + i + seed)) * 0.6;
          ctx.beginPath(); ctx.arc(x, y, 3 + seed % 3, 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.restore();
    }
    for (let i = 0; i < 6; i++) {
      const t = (i / 6 + frameIndex / frames) % 1;
      let x, y;
      if (t < 0.25) { x = 21 + (gifWidth - 42) * (t * 4); y = 21; }
      else if (t < 0.5) { x = gifWidth - 21; y = 21 + (gifHeight - 42) * ((t - 0.25) * 4); }
      else if (t < 0.75) { x = gifWidth - 21 - (gifWidth - 42) * ((t - 0.5) * 4); y = gifHeight - 21; }
      else { x = 21; y = gifHeight - 21 - (gifHeight - 42) * ((t - 0.75) * 4); }
      ctx.globalAlpha = 0.45 + 0.55 * ((Math.sin(phase + i) + 1) / 2);
      ctx.beginPath(); ctx.arc(x, y, 2 + (i % 2), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const pixels = ctx.getImageData(0, 0, outputWidth, outputHeight).data;
    const palette = quantize(pixels, 128);
    const indexed = applyPalette(pixels, palette);
    encoder.writeFrame(indexed, outputWidth, outputHeight, { palette, delay: 125, repeat: 0 });
  }
  encoder.finish();
  return Buffer.from(encoder.bytes());
}
