import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { AttachmentBuilder } from "discord.js";
import * as gifencModule from "gifenc";

const GIFEncoder = gifencModule.GIFEncoder ?? gifencModule.default?.GIFEncoder;
const quantize = gifencModule.quantize ?? gifencModule.default?.quantize;
const applyPalette = gifencModule.applyPalette ?? gifencModule.default?.applyPalette;
const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_INPUT = 32 * 1024 * 1024;
const DISCORD_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

async function downloadAttachment(attachment) {
  if (!attachment?.url) throw new TypeError("Attach an image or video to this command.");
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !DISCORD_HOSTS.has(url.hostname)) throw new TypeError("Only files uploaded directly to Discord are supported.");
  if (attachment.size > MAX_INPUT) throw new RangeError("The source file must be 32 MiB or smaller.");
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!response.ok) throw new Error("Avero couldn't download that Discord attachment.");
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.length || data.length > MAX_INPUT) throw new RangeError("The source file must be 32 MiB or smaller.");
  return data;
}

function encodeGifFrame(rgba, width, height, colors = 256) {
  const palette = quantize(rgba, colors);
  const indexed = applyPalette(rgba, palette);
  const encoder = GIFEncoder();
  encoder.writeFrame(indexed, width, height, { palette, delay: 100, repeat: 0 });
  encoder.finish();
  return Buffer.from(encoder.bytes());
}

async function makeImageGif(buffer) {
  const image = await loadImage(buffer);
  if (!image.width || !image.height || image.width * image.height > 60_000_000) throw new RangeError("That image is too large to process safely.");
  let last;
  for (const maxDimension of [720, 560, 440, 320, 240]) {
    const ratio = Math.min(1, maxDimension / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * ratio));
    const height = Math.max(1, Math.round(image.height * ratio));
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    for (const colors of [256, 128, 64]) {
      const output = encodeGifFrame(rgba, width, height, colors);
      if (output.length <= MAX_OUTPUT) return output;
      last = output;
    }
  }
  if (last?.length > MAX_OUTPUT) throw new RangeError("This image could not be compressed below 8 MiB. Try a smaller source image.");
  return last;
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 90000);
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr || "FFmpeg could not process this media."));
    });
  });
}

async function makeVideoGif(buffer, extension = ".mp4") {
  const dir = await mkdtemp(path.join(os.tmpdir(), "avero-gif-"));
  try {
    const input = path.join(dir, "source" + extension);
    const output = path.join(dir, "result.gif");
    await writeFile(input, buffer);
    let lastSize = 0;
    for (const profile of [
      { width: 480, fps: 12, colors: 128 },
      { width: 360, fps: 10, colors: 96 },
      { width: 280, fps: 8, colors: 64 },
      { width: 220, fps: 7, colors: 48 }
    ]) {
      await rm(output, { force: true });
      const filter = "fps=" + profile.fps + ",scale=" + profile.width + ":-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=" + profile.colors + ":stats_mode=diff[p];[s1][p]paletteuse=dither=bayer";
      await runFfmpeg(["-y", "-i", input, "-an", "-t", "12", "-vf", filter, "-loop", "0", output]);
      const size = (await stat(output)).size;
      lastSize = size;
      if (size <= MAX_OUTPUT) return await readFile(output);
    }
    throw new RangeError("Avero tried balanced compression, but this video still exceeds 8 MiB (" + (lastSize / 1048576).toFixed(1) + " MiB). Try a shorter clip.");
  } catch (error) {
    if (error?.code === "ENOENT") throw new TypeError("Video-to-GIF conversion needs FFmpeg installed on the Avero server. Image-to-GIF conversion is available without it.");
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function convertGif(attachment) {
  const buffer = await downloadAttachment(attachment);
  const type = String(attachment.contentType ?? "").toLowerCase();
  const name = attachment.name ?? "";
  const isGif = type === "image/gif" || /\.gif$/i.test(name);
  const isImage = type.startsWith("image/") || /\.(png|jpe?g|webp|bmp)$/i.test(name);
  const isVideo = type.startsWith("video/") || /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(name);
  if (!isImage && !isVideo && !isGif) throw new TypeError("Attach a supported image or video file.");
  const output = isGif && buffer.length <= MAX_OUTPUT
    ? buffer
    : isImage && !isGif ? await makeImageGif(buffer) : await makeVideoGif(buffer, path.extname(name) || (isGif ? ".gif" : ".mp4"));
  if (output.length > MAX_OUTPUT) throw new RangeError("Avero couldn't produce a GIF under 8 MiB. Try a smaller or shorter source.");
  return new AttachmentBuilder(output, { name: "avero-converted.gif" });
}

async function addWhiteCaption(attachment, caption) {
  if (!(String(attachment?.contentType ?? "").startsWith("image/") || /\.(png|jpe?g|webp|bmp)$/i.test(attachment?.name ?? ""))) throw new TypeError("White-box captions currently support image attachments.");
  const buffer = await downloadAttachment(attachment);
  const image = await loadImage(buffer);
  if (!image.width || !image.height || image.width * image.height > 60_000_000) throw new RangeError("That image is too large to process safely.");
  const width = Math.min(1600, image.width);
  const ratio = width / image.width;
  const imageHeight = Math.round(image.height * ratio);
  const fontSize = Math.max(18, Math.min(44, Math.round(width / 22)));
  const boxHeight = Math.max(90, fontSize * 2.8);
  const canvas = createCanvas(width, imageHeight + boxHeight);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, width, imageHeight);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, imageHeight, width, boxHeight);
  ctx.fillStyle = "#171717";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 " + fontSize + "px sans-serif";
  const words = caption.trim().split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (ctx.measureText(next).width > width - 48 && line) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > 3) throw new RangeError("Caption is too long. Keep it to three lines or fewer.");
  const lineHeight = fontSize * 1.2;
  const startY = imageHeight + (boxHeight - lines.length * lineHeight) / 2 + lineHeight / 2;
  lines.forEach((text, index) => ctx.fillText(text, width / 2, startY + index * lineHeight, width - 48));
  return new AttachmentBuilder(await canvas.encode("png"), { name: "avero-caption.png" });
}

async function resizeImage(attachment, width, height) {
  if (!(String(attachment?.contentType ?? "").startsWith("image/") || /\.(png|jpe?g|webp|bmp)$/i.test(attachment?.name ?? ""))) throw new TypeError("Resize currently supports image attachments.");
  const buffer = await downloadAttachment(attachment);
  const image = await loadImage(buffer);
  if (!image.width || !image.height || image.width * image.height > 60_000_000) throw new RangeError("That image is too large to process safely.");
  const targetWidth = Math.max(32, Math.min(2048, width));
  const targetHeight = height ? Math.max(32, Math.min(2048, height)) : Math.round(image.height * targetWidth / image.width);
  const canvas = createCanvas(targetWidth, targetHeight);
  canvas.getContext("2d").drawImage(image, 0, 0, targetWidth, targetHeight);
  return new AttachmentBuilder(await canvas.encode("png"), { name: "avero-resized.png" });
}

async function grayscaleImage(attachment) {
  if (!(String(attachment?.contentType ?? "").startsWith("image/") || /\.(png|jpe?g|webp|bmp)$/i.test(attachment?.name ?? ""))) throw new TypeError("Grayscale currently supports image attachments.");
  const buffer = await downloadAttachment(attachment);
  const image = await loadImage(buffer);
  if (!image.width || !image.height || image.width * image.height > 60_000_000) throw new RangeError("That image is too large to process safely.");
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const frame = ctx.getImageData(0, 0, image.width, image.height);
  for (let i = 0; i < frame.data.length; i += 4) {
    const gray = Math.round(frame.data[i] * 0.299 + frame.data[i + 1] * 0.587 + frame.data[i + 2] * 0.114);
    frame.data[i] = frame.data[i + 1] = frame.data[i + 2] = gray;
  }
  ctx.putImageData(frame, 0, 0);
  return new AttachmentBuilder(await canvas.encode("png"), { name: "avero-grayscale.png" });
}

export const convertCommand = Object.freeze({
  data: Object.freeze({
    name: "convert",
    description: "Convert and edit images or clips with Avero.",
    options: [
      { type: 1, name: "gif", description: "Convert an image or the first 12 seconds of a video to a GIF under 8 MiB.", options: [{ type: 11, name: "attachment", description: "Image or video to convert.", required: true }] },
      { type: 1, name: "caption", description: "Add a clean white caption box to an image.", options: [{ type: 11, name: "attachment", description: "Image to caption.", required: true }, { type: 3, name: "text", description: "Caption text.", required: true, max_length: 180 }] },
      { type: 1, name: "resize", description: "Resize an image to custom dimensions.", options: [{ type: 11, name: "attachment", description: "Image to resize.", required: true }, { type: 4, name: "width", description: "Output width (32–2048).", required: true, min_value: 32, max_value: 2048 }, { type: 4, name: "height", description: "Optional output height (32–2048).", required: false, min_value: 32, max_value: 2048 }] },
      { type: 1, name: "grayscale", description: "Make an image grayscale.", options: [{ type: 11, name: "attachment", description: "Image to edit.", required: true }] }
    ]
  }),
  async execute(interaction) {
    await interaction.deferReply();
    try {
      const action = interaction.options.getSubcommand();
      const attachment = interaction.options.getAttachment("attachment", true);
      let file;
      if (action === "gif") file = await convertGif(attachment);
      else if (action === "caption") file = await addWhiteCaption(attachment, interaction.options.getString("text", true));
      else if (action === "resize") file = await resizeImage(attachment, interaction.options.getInteger("width", true), interaction.options.getInteger("height"));
      else if (action === "grayscale") file = await grayscaleImage(attachment);
      else throw new TypeError("Choose a supported conversion.");
      await interaction.editReply({ content: action === "gif" ? "GIF ready · balanced compression · under 8 MiB." : "Your edited image is ready.", files: [file] });
    } catch (error) {
      const message = error instanceof TypeError || error instanceof RangeError
        ? error.message
        : "Avero couldn't process that file. Check the attachment type and try again.";
      await interaction.editReply({ content: message, files: [] });
    }
  }
});
