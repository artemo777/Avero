import { createCanvas, loadImage } from "@napi-rs/canvas";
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

  const frameColors = {
    aurora_frame: "#70e4d0", nebula_cape: "#bd9cff", moonlit_token: "#9bd5ff",
    prism_crown: "#f3d477", pixel_cape: "#a8b7ff", cloud_specs: "#d5e8ff",
    comet_trail: "#ffad82", mossy_mug: "#9bd29c", paper_crown: "#e8d7a6",
    blueprint_frame: "#74baff", mono_frame: "#aeb5c0", chibi_frame: "#78b8ff",
    cobalt_frame: "#4c9dff", frost_frame: "#b7e4ff", ember_frame: "#ff986c", starlight_frame: "#b8a7ff",
    solar_flare_frame: "#ffbd55", deepsea_frame: "#55c8d8", circuit_pulse_frame: "#67f0d0", rose_gold_frame: "#e89aaf"
  };
  const frameGradient = ctx.createLinearGradient(avatarX - avatarR, avatarY - avatarR, avatarX + avatarR, avatarY + avatarR);
  frameGradient.addColorStop(0, frameColors[frame] ?? cosmeticColor(frame, accent));
  frameGradient.addColorStop(0.52, accent);
  frameGradient.addColorStop(1, frameColors[frame] ?? accent);
  ctx.strokeStyle = frame ? frameGradient : accent;
  ctx.lineWidth = frame ? 13 : 7;
  ctx.beginPath(); ctx.arc(avatarX, avatarY, avatarR + 8, 0, Math.PI * 2); ctx.stroke();
  if (frame) {
    ctx.strokeStyle = "rgba(255,255,255,0.78)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(avatarX, avatarY, avatarR + 20, 0, Math.PI * 2); ctx.stroke();
    if (frame === "prism_crown") {
      const jewelColors = ["#9d7cff", "#55d9f4", "#f7b5ee", "#ffd76a"];
      jewelColors.forEach((color, index) => {
        const angle = index * Math.PI / 2 + Math.PI / 4;
        const x = avatarX + Math.cos(angle) * 124;
        const y = avatarY + Math.sin(angle) * 124;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.moveTo(x, y - 14); ctx.lineTo(x + 11, y); ctx.lineTo(x, y + 14); ctx.lineTo(x - 11, y); ctx.closePath(); ctx.fill();
      });
    } else if (frame === "aurora_frame") {
      ctx.strokeStyle = frameGradient;
      ctx.lineWidth = 5;
      for (let band = 0; band < 3; band++) {
        ctx.beginPath(); ctx.ellipse(avatarX, avatarY, 112 + band * 12, 78 + band * 14, -0.35 + band * 0.35, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (frame === "deepsea_frame") {
      ctx.strokeStyle = frameGradient;
      for (let wave = 0; wave < 3; wave++) {
        ctx.lineWidth = 3 + wave;
        ctx.beginPath(); ctx.arc(avatarX, avatarY + 10, 112 + wave * 10, Math.PI * 0.12, Math.PI * 0.88); ctx.stroke();
      }
    } else if (frame === "circuit_pulse_frame") {
      ctx.strokeStyle = frameGradient;
      ctx.lineWidth = 4;
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(avatarX + side * 72, avatarY - 116); ctx.lineTo(avatarX + side * 112, avatarY - 116);
        ctx.lineTo(avatarX + side * 128, avatarY - 92); ctx.lineTo(avatarX + side * 128, avatarY - 52); ctx.stroke();
        ctx.beginPath(); ctx.arc(avatarX + side * 128, avatarY - 52, 5, 0, Math.PI * 2); ctx.fill();
      }
    } else if (frame === "rose_gold_frame") {
      ctx.strokeStyle = frameGradient;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(avatarX, avatarY, 126, 0, Math.PI * 2); ctx.stroke();
      for (let sparkle = 0; sparkle < 8; sparkle++) {
        const angle = sparkle * Math.PI / 4;
        const x = avatarX + Math.cos(angle) * 132;
        const y = avatarY + Math.sin(angle) * 132;
        ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y); ctx.moveTo(x, y - 6); ctx.lineTo(x, y + 6); ctx.stroke();
      }
    } else if (frame === "pixel_cape" || frame === "paper_crown" || frame === "mono_frame" || frame === "blueprint_frame") {
      ctx.fillStyle = frameColors[frame];
      for (const [dx, dy] of [[-120, -42], [120, -42], [-112, 54], [112, 54]]) {
        ctx.fillRect(avatarX + dx - 5, avatarY + dy - 5, 10, 10);
      }
    } else if (frame === "nebula_cape" || frame === "comet_trail" || frame === "cobalt_frame" || frame === "starlight_frame" || frame === "frost_frame") {
      ctx.strokeStyle = frameColors[frame];
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(avatarX, avatarY, 126, 48, -0.42, 0, Math.PI * 2); ctx.stroke();
      if (frame === "starlight_frame" || frame === "cobalt_frame") {
        for (const [dx, dy] of [[-118, -44], [118, -44], [-118, 44], [118, 44]]) {
          ctx.beginPath(); ctx.arc(avatarX + dx, avatarY + dy, 5, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else if (frame === "ember_frame" || frame === "chibi_frame") {
      ctx.fillStyle = frameColors[frame];
      for (const [dx, dy] of [[-120, -72], [120, -72], [-120, 72], [120, 72]]) {
        ctx.beginPath(); ctx.arc(avatarX + dx, avatarY + dy, frame === "chibi_frame" ? 7 : 5, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      const seed = [...String(frame)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
      ctx.fillStyle = frameColors[frame] ?? cosmeticColor(frame, accent);
      ctx.strokeStyle = frameGradient;
      ctx.lineWidth = 3;
      const mode = seed % 5;
      if (mode === 0) {
        ctx.setLineDash([5, 7]);
        ctx.beginPath(); ctx.arc(avatarX, avatarY, 128, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < 7; i++) {
          const angle = (i / 7) * Math.PI * 2 + seed * 0.01;
          const x = avatarX + Math.cos(angle) * 128;
          const y = avatarY + Math.sin(angle) * 128;
          ctx.beginPath(); ctx.arc(x, y, 3 + (i % 3), 0, Math.PI * 2); ctx.fill();
        }
      } else if (mode === 1) {
        for (const side of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(avatarX + side * 72, avatarY - 128);
          ctx.lineTo(avatarX + side * 128, avatarY - 128); ctx.lineTo(avatarX + side * 128, avatarY - 72);
          ctx.moveTo(avatarX + side * 72, avatarY + 128);
          ctx.lineTo(avatarX + side * 128, avatarY + 128); ctx.lineTo(avatarX + side * 128, avatarY + 72); ctx.stroke();
        }
      } else if (mode === 2) {
        for (let i = 0; i < 12; i++) {
          const angle = i * Math.PI / 6 + seed * 0.005;
          const x = avatarX + Math.cos(angle) * 128;
          const y = avatarY + Math.sin(angle) * 128;
          ctx.beginPath(); ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(angle + 0.4) * 12, y + Math.sin(angle + 0.4) * 12);
          ctx.lineTo(x + Math.cos(angle - 0.4) * 22, y + Math.sin(angle - 0.4) * 22); ctx.stroke();
        }
      } else if (mode === 3) {
        for (let i = 0; i < 3; i++) {
          ctx.globalAlpha = 0.45 + i * 0.2;
          ctx.beginPath(); ctx.ellipse(avatarX, avatarY, 118 + i * 8, 118 - i * 7, (seed % 30) * Math.PI / 180, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else {
        for (let i = 0; i < 8; i++) {
          const angle = i * Math.PI / 4 + seed * 0.003;
          const x = avatarX + Math.cos(angle) * 128;
          const y = avatarY + Math.sin(angle) * 128;
          ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x + 8, y); ctx.lineTo(x, y + 9); ctx.lineTo(x - 8, y); ctx.closePath(); ctx.fill();
        }
      }
    }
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
    ctx.save();
    const decorationGradient = ctx.createLinearGradient(avatarX - 120, avatarY - 120, avatarX + 120, avatarY + 120);
    decorationGradient.addColorStop(0, accent);
    decorationGradient.addColorStop(0.5, colorHex((Number(accentColor) ^ 0x5a38c7) & 0xffffff));
    decorationGradient.addColorStop(1, colorHex((Number(accentColor) ^ 0x1d7b91) & 0xffffff));
    ctx.strokeStyle = decorationGradient;
    ctx.fillStyle = decorationGradient;
    ctx.lineWidth = 5;
    if (avatarDecoration === "halo_ring") {
      ctx.beginPath(); ctx.ellipse(avatarX, avatarY - 112, 58, 16, -0.12, 0, Math.PI * 2); ctx.stroke();
    } else if (avatarDecoration === "cloud_specs") {
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.roundRect(avatarX - 72, avatarY - 18, 60, 42, 16); ctx.roundRect(avatarX + 12, avatarY - 18, 60, 42, 16); ctx.moveTo(avatarX - 12, avatarY); ctx.lineTo(avatarX + 12, avatarY); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(avatarX - 72, avatarY - 2); ctx.lineTo(avatarX - 88, avatarY - 12); ctx.moveTo(avatarX + 72, avatarY - 2); ctx.lineTo(avatarX + 88, avatarY - 12); ctx.stroke();
    } else if (avatarDecoration === "paper_crown") {
      ctx.beginPath(); ctx.moveTo(avatarX - 64, avatarY - 108); ctx.lineTo(avatarX - 52, avatarY - 148); ctx.lineTo(avatarX - 18, avatarY - 120); ctx.lineTo(avatarX, avatarY - 162); ctx.lineTo(avatarX + 20, avatarY - 120); ctx.lineTo(avatarX + 54, avatarY - 148); ctx.lineTo(avatarX + 66, avatarY - 108); ctx.closePath(); ctx.fill();
      ctx.fillRect(avatarX - 62, avatarY - 106, 124, 13);
    } else if (avatarDecoration === "pixel_cape") {
      ctx.globalAlpha = 0.72;
      ctx.beginPath(); ctx.moveTo(avatarX - 76, avatarY + 36); ctx.lineTo(avatarX - 126, avatarY + 104); ctx.lineTo(avatarX - 48, avatarY + 92); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(avatarX + 76, avatarY + 36); ctx.lineTo(avatarX + 126, avatarY + 104); ctx.lineTo(avatarX + 48, avatarY + 92); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    } else if (avatarDecoration === "moonlit_token") {
      ctx.beginPath(); ctx.arc(avatarX - 112, avatarY - 84, 24, 0, Math.PI * 2);
      ctx.arc(avatarX - 101, avatarY - 94, 22, 0, Math.PI * 2, true); ctx.fill("evenodd");
      ctx.beginPath(); ctx.arc(avatarX - 112, avatarY - 84, 3, 0, Math.PI * 2); ctx.fill();
    } else if (avatarDecoration === "mossy_mug") {
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.roundRect(avatarX + 88, avatarY + 58, 34, 30, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(avatarX + 126, avatarY + 73, 10, -Math.PI / 2, Math.PI / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(avatarX + 100, avatarY + 48); ctx.quadraticCurveTo(avatarX + 92, avatarY + 34, avatarX + 104, avatarY + 24); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(avatarX + 110, avatarY + 88, 14, 4, 0, 0, Math.PI * 2); ctx.fill();
    } else if (avatarDecoration === "orbit_spark") {
      for (const [dx, dy] of [[-116, -58], [112, -74], [104, 74], [-108, 82]]) {
        ctx.beginPath(); ctx.arc(avatarX + dx, avatarY + dy, 7, 0, Math.PI * 2); ctx.fill();
      }
    } else if (avatarDecoration === "pixel_wings") {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          ctx.globalAlpha = 0.9 - i * 0.2;
          ctx.fillRect(avatarX + side * (106 + i * 12), avatarY - 26 + i * 28, 12, 12);
        }
      }
    } else {
      const seed = [...String(avatarDecoration)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 4;
      const drawDiamond = (x, y, size) => {
        ctx.beginPath(); ctx.moveTo(x, y - size); ctx.lineTo(x + size * 0.72, y);
        ctx.lineTo(x, y + size); ctx.lineTo(x - size * 0.72, y); ctx.closePath(); ctx.fill();
      };
      if (avatarDecoration === "crystal_horns" || avatarDecoration === "amethyst_tiara") {
        for (const side of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(avatarX + side * 72, avatarY - 74);
          ctx.lineTo(avatarX + side * 112, avatarY - 142); ctx.lineTo(avatarX + side * 124, avatarY - 48);
          ctx.closePath(); ctx.fill();
        }
      } else if (avatarDecoration === "orbiting_moons" || avatarDecoration === "celestial_rings" || avatarDecoration === "void_orbit") {
        for (let ring = 0; ring < (avatarDecoration === "celestial_rings" ? 3 : 2); ring++) {
          ctx.globalAlpha = 0.8 - ring * 0.16;
          ctx.beginPath(); ctx.ellipse(avatarX, avatarY, 120 + ring * 10, 58 + ring * 12, -0.5 + ring * 0.45, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(avatarX + 112, avatarY - 58, 9, 0, Math.PI * 2); ctx.fill();
      } else if (avatarDecoration === "frost_antlers" || avatarDecoration === "ivy_crown" || avatarDecoration === "leaf_circlet") {
        for (const side of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(avatarX + side * 54, avatarY - 78);
          ctx.quadraticCurveTo(avatarX + side * 102, avatarY - 118, avatarX + side * 94, avatarY - 154); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(avatarX + side * 82, avatarY - 112);
          ctx.lineTo(avatarX + side * 116, avatarY - 132); ctx.stroke();
          ctx.beginPath(); ctx.ellipse(avatarX + side * 92, avatarY - 130, 9, 17, side * -0.7, 0, Math.PI * 2); ctx.fill();
        }
      } else if (avatarDecoration === "butterfly_aura" || avatarDecoration === "rose_petals" || avatarDecoration === "ribbon_bloom") {
        for (let petal = 0; petal < 8; petal++) {
          const angle = petal * Math.PI / 4;
          const x = avatarX + Math.cos(angle) * 122;
          const y = avatarY + Math.sin(angle) * 122;
          ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
          ctx.beginPath(); ctx.ellipse(0, 0, 9, 19, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }
      } else if (avatarDecoration === "solar_circlet" || avatarDecoration === "flame_crown" || avatarDecoration === "ember_foxfire") {
        for (let ray = 0; ray < 12; ray++) {
          const angle = -Math.PI / 2 + ray * Math.PI / 11;
          const x = avatarX + Math.cos(angle) * 126;
          const y = avatarY + Math.sin(angle) * 126;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(angle) * 16, y + Math.sin(angle) * 16); ctx.stroke();
        }
      } else if (avatarDecoration === "mecha_halo" || avatarDecoration === "pixel_aureole") {
        for (let block = 0; block < 16; block++) {
          const angle = block * Math.PI / 8;
          const x = avatarX + Math.cos(angle) * 126;
          const y = avatarY + Math.sin(angle) * 126;
          ctx.fillRect(x - 5, y - 5, 10, 10);
        }
      } else if (avatarDecoration === "thunder_aura" || avatarDecoration === "comet_horns" || avatarDecoration === "diamond_drift") {
        for (const side of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(avatarX + side * 84, avatarY - 112);
          ctx.lineTo(avatarX + side * 124, avatarY - 62); ctx.lineTo(avatarX + side * 94, avatarY - 34);
          ctx.lineTo(avatarX + side * 132, avatarY + 10); ctx.stroke();
          drawDiamond(avatarX + side * 122, avatarY + 66, 10);
        }
      } else {
        for (let mark = 0; mark < 6; mark++) {
          const angle = mark * Math.PI / 3 + (seed % 13) * Math.PI / 180;
          const x = avatarX + Math.cos(angle) * (120 + (seed % 9));
          const y = avatarY + Math.sin(angle) * (120 + (seed % 7));
          if (seed % 2) drawDiamond(x, y, 8 + mark % 3);
          else { ctx.beginPath(); ctx.arc(x, y, 5 + mark % 4, 0, Math.PI * 2); ctx.fill(); }
        }
        ctx.beginPath(); ctx.ellipse(avatarX, avatarY - 2, 116 + seed % 13, 118 + seed % 9, (seed % 30) * Math.PI / 180, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
  }

  const textX = 330;
  if (showIdentity) {
    ctx.fillStyle = "#f7f8fc";
    const safeName = String(username).slice(0, 48);
    ctx.font = "700 " + fitText(ctx, safeName, 760, 58) + "px sans-serif";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(safeName, textX, 205, 620);
    const nameWidth = Math.min(620, ctx.measureText(safeName).width);
    const visibleBadges = Array.isArray(badges) ? badges.slice(0, 5) : [];
    visibleBadges.forEach((badge, index) => {
      const size = 38;
      const x = Math.min(WIDTH - 92, textX + nameWidth + 18 + index * 44);
      const y = 172;
      const gradient = ctx.createLinearGradient(x, y, x + size, y + size);
      const colors = Array.isArray(badge.colors) ? badge.colors : [0x8b7cff, 0x3c2b85];
      gradient.addColorStop(0, colorHex(colors[0]));
      gradient.addColorStop(1, colorHex(colors[1]));
      ctx.save();
      ctx.shadowColor = colorHex(colors[0]);
      ctx.shadowBlur = 12;
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(x + size * 0.5, y + 1);
      ctx.lineTo(x + size - 3, y + size * 0.2);
      ctx.lineTo(x + size * 0.88, y + size * 0.76);
      ctx.lineTo(x + size * 0.5, y + size - 1);
      ctx.lineTo(x + size * 0.12, y + size * 0.76);
      ctx.lineTo(x + 3, y + size * 0.2);
      ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.96)";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.36)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + size * 0.5, y + 5); ctx.lineTo(x + size * 0.5, y + size - 5); ctx.stroke();
      ctx.font = "700 22px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(String(badge.icon ?? "✦"), x + size / 2, y + size / 2 + 1);
      ctx.restore();
    });
    ctx.fillStyle = "rgba(255,255,255,0.84)";
    ctx.font = "600 22px sans-serif";
    ctx.fillText(title ? String(title).slice(0, 46) : "Avero member", textX + 2, 252);
  }


  if (bio) {
    const safeBio = String(bio).replaceAll(String.fromCharCode(10), " ").replaceAll(String.fromCharCode(13), " ").slice(0, 120);
    rounded(ctx, textX, 300, 790, 64, 18);
    ctx.fillStyle = "rgba(5,9,20,0.76)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#f4f6ff";
    ctx.font = "600 19px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const bioLines = [];
    let currentBioLine = "";
    for (const word of safeBio.split(/\s+/)) {
      const candidate = currentBioLine ? currentBioLine + " " + word : word;
      if (currentBioLine && ctx.measureText(candidate).width > 748 && bioLines.length < 1) {
        bioLines.push(currentBioLine);
        currentBioLine = word;
      } else {
        currentBioLine = candidate;
      }
    }
    if (currentBioLine) bioLines.push(currentBioLine);
    bioLines.slice(0, 2).forEach((line, index) => ctx.fillText(line, textX + 20, 320 + index * 24, 748));
  }

  // Compact premium stat tiles with clear hierarchy.
  const statY = 402;
  const statItems = [
    { label: "COINS", value: Number(coins).toLocaleString("en-US"), icon: "◆" },
    { label: "COLLECTION", value: String(collectionCount) + " items", icon: "✦" },
    { label: "GAMES PLAYED", value: Number(gamesPlayed).toLocaleString("en-US"), icon: "◈" },
    { label: "DAILY STREAK", value: String(dailyStreak) + " days", icon: "↗" }
  ];
  statItems.forEach((item, index) => {
    const x = textX + index * 202;
    rounded(ctx, x, statY, 184, 76, 18);
    ctx.fillStyle = "rgba(5,8,18,0.76)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.font = "700 19px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(item.icon, x + 16, statY + 25);
    ctx.fillStyle = "rgba(255,255,255,0.78)";
    ctx.font = "700 12px sans-serif";
    ctx.fillText(item.label, x + 44, statY + 25);
    ctx.fillStyle = "#f7f8fc";
    ctx.font = "700 23px sans-serif";
    ctx.fillText(item.value, x + 16, statY + 54, 152);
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
      visibleBadges.forEach((badge, index) => {
        const x = 68 + index * 214;
        rounded(ctx, x, 526, 198, 52, 14);
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.13)";
        ctx.stroke();
        ctx.font = "600 16px sans-serif";
        ctx.fillStyle = accent;
        ctx.textBaseline = "middle";
        ctx.fillText(String(badge.icon ?? "✦"), x + 14, 552);
        ctx.fillStyle = "#f5f6fa";
        ctx.fillText(String(badge.name).slice(0, 18), x + 42, 552, 140);
      });
    }
  }

  // Profile frames now wrap the full card, not the avatar ring.
  if (frame) {
    const frameColor = frameColors[frame] ?? accent;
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
  const colorMap = { aurora_frame: "#70e4d0", nebula_cape: "#bd9cff", cobalt_frame: "#4c9dff", frost_frame: "#b7e4ff", ember_frame: "#ff986c", starlight_frame: "#b8a7ff", solar_flare_frame: "#ffbd55", deepsea_frame: "#55c8d8", circuit_pulse_frame: "#67f0d0", rose_gold_frame: "#e89aaf", blueprint_frame: "#74baff", mono_frame: "#aeb5c0", chibi_frame: "#78b8ff", pixel_cape: "#a8b7ff", paper_crown: "#e8d7a6", comet_trail: "#ffad82", mossy_mug: "#9bd29c", cloud_specs: "#d5e8ff", moonlit_token: "#9bd5ff", prism_crown: "#f3d477" };
  const accent = colorMap[frameId] ?? cosmeticColor(frameId, colorHex(options.accentColor));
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
      const decorationColor = cosmeticColor(options.avatarDecoration, colorHex(options.accentColor));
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
