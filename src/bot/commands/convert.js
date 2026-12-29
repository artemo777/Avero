import { AttachmentBuilder, MessageFlags } from "discord.js";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import * as gifencModule from "gifenc";
import { classifyMediaAttachment, buildMediaProcessingArgs } from "./media-processing.js";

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
      else reject(new Error("FFmpeg exited with code " + code + ". " + (stderr || "No FFmpeg diagnostic output was captured.")));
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

const captionEmojiCache = new Map();
const TWEMOJI_BASE = "https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/";
const DISCORD_EMOJI_BASE = "https://cdn.discordapp.com/emojis/";

export function tokenizeCaption(value) {
  const segments = new Intl.Segmenter("en", { granularity: "word" });
  const result = [];
  const customEmojiPattern = /(<a?:[a-zA-Z0-9_]{2,32}:\d{17,20}>)/g;
  for (const part of String(value).split(customEmojiPattern)) {
    if (!part) continue;
    const custom = part.match(/^<a?:([a-zA-Z0-9_]{2,32}):(\d{17,20})>$/);
    if (custom) {
      result.push({ type: "emoji", source: part, key: "discord:" + custom[2], url: DISCORD_EMOJI_BASE + custom[2] + ".png?size=128&quality=lossless" });
      continue;
    }
    for (const word of segments.segment(part)) {
      if (/^\s+$/u.test(word.segment)) {
        result.push({ type: "text", value: word.segment });
        continue;
      }
      const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });
      for (const item of graphemes.segment(word.segment)) {
        const value = item.segment;
        if (/[\p{Extended_Pictographic}\p{Regional_Indicator}]|\u20e3/u.test(value)) {
          const codepoints = Array.from(value, (character) => character.codePointAt(0).toString(16))
            .filter((point) => point !== "fe0f" && point !== "fe0e");
          result.push({ type: "emoji", source: value, key: "unicode:" + codepoints.join("-"), url: TWEMOJI_BASE + codepoints.join("-") + ".svg" });
        } else {
          result.push({ type: "text", value });
        }
      }
    }
  }
  return result;
}

async function loadCaptionEmoji(token) {
  if (!captionEmojiCache.has(token.key)) {
    const pending = (async () => {
      const response = await fetch(token.url, { signal: AbortSignal.timeout(10000), redirect: "error" });
      if (!response.ok) throw new Error("Emoji artwork request failed.");
      const declaredLength = Number(response.headers.get("content-length") ?? 0);
      if (declaredLength > 1024 * 1024) throw new Error("Emoji artwork is unexpectedly large.");
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || bytes.length > 1024 * 1024) throw new Error("Emoji artwork is unexpectedly large.");
      return loadImage(bytes);
    })();
    captionEmojiCache.set(token.key, pending);
    pending.catch(() => captionEmojiCache.delete(token.key));
  }
  return captionEmojiCache.get(token.key);
}

export function getCaptionBarMetrics(width) {
  const fontSize = Math.max(20, Math.min(52, Math.round(width / 18)));
  return { fontSize, boxHeight: Math.max(120, Math.round(fontSize * 3.2)) };
}

async function renderCaptionBar(width, caption) {
  const { fontSize, boxHeight } = getCaptionBarMetrics(width);
  const canvas = createCanvas(width, boxHeight);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, boxHeight);
  ctx.fillStyle = "#171717";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = "700 " + fontSize + "px sans-serif";

  const tokens = tokenizeCaption(caption.trim());
  const rendered = [];
  let line = [];
  let lineWidth = 0;
  for (const token of tokens) {
    const tokenWidth = token.type === "emoji" ? fontSize * 1.12 : ctx.measureText(token.value).width;
    if (lineWidth + tokenWidth > width - 48 && line.length) {
      rendered.push({ tokens: line, width: lineWidth });
      line = [];
      lineWidth = 0;
      if (token.type === "text" && /^\s+$/u.test(token.value)) continue;
    }
    line.push({ ...token, width: tokenWidth });
    lineWidth += tokenWidth;
  }
  if (line.length) rendered.push({ tokens: line, width: lineWidth });
  if (rendered.length > 3) throw new RangeError("Caption is too long. Keep it to three lines or fewer.");
  if (rendered.some((entry) => entry.width > width - 48)) throw new RangeError("A word or emoji is too wide for this image. Use a shorter caption.");

  const emojiTokens = rendered.flatMap((entry) => entry.tokens.filter((token) => token.type === "emoji"));
  if (emojiTokens.length > 24) throw new RangeError("Use 24 emojis or fewer in one caption.");
  const emojiImages = new Map();
  try {
    await Promise.all(emojiTokens.map(async (token) => emojiImages.set(token.key, await loadCaptionEmoji(token))));
  } catch {
    throw new TypeError("Avero couldn't load the full-color emoji artwork, so it stopped instead of outputting broken or monochrome emoji.");
  }

  const lineHeight = fontSize * 1.25;
  const startY = (boxHeight - rendered.length * lineHeight) / 2 + lineHeight / 2;
  for (let row = 0; row < rendered.length; row += 1) {
    const entry = rendered[row];
    let x = (width - entry.width) / 2;
    const y = startY + row * lineHeight;
    for (const token of entry.tokens) {
      if (token.type === "emoji") {
        const emoji = emojiImages.get(token.key);
        const size = fontSize * 1.08;
        ctx.drawImage(emoji, x, y - size / 2, size, size);
      } else {
        ctx.fillStyle = "#171717";
        ctx.fillText(token.value, x, y);
      }
      x += token.width;
    }
  }
  return { buffer: await canvas.encode("png"), height: boxHeight };
}

export function buildCaptionGifInputArgs(inputPath) {
  // Ignore the source GIF's loop extension so infinite-loop GIFs are processed
  // once; the output GIF is still configured to loop forever.
  return ["-ignore_loop", "1", "-i", inputPath];
}

export function buildCaptionGifFilter(profile, sourceWidth, captionBarHeight) {
  const captionHeight = Math.max(1, Math.round(captionBarHeight * profile.width / sourceWidth));
  return "[0:v]fps=" + profile.fps + ",scale=" + profile.width + ":-1:flags=lanczos,pad=" +
    profile.width + ":ih+" + captionHeight + ":0:" + captionHeight +
    ":color=white[base];[1:v]scale=" + profile.width + ":" + captionHeight + "[cap];" +
    "[base][cap]overlay=0:0:eof_action=repeat:shortest=0,split[s0][s1];" +
    "[s0]palettegen=max_colors=" + profile.colors + ":stats_mode=diff[p];" +
    "[s1][p]paletteuse=dither=bayer";
}

async function makeCaptionedGif(buffer, captionBar, width) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "avero-caption-"));
  try {
    const input = path.join(dir, "source.gif");
    const overlay = path.join(dir, "caption.png");
    const output = path.join(dir, "captioned.gif");
    await writeFile(input, buffer);
    await writeFile(overlay, captionBar.buffer);
    let lastSize = 0;
    for (const profile of [
      { width, fps: 15, colors: 128 },
      { width: Math.min(width, 960), fps: 12, colors: 112 },
      { width: Math.min(width, 800), fps: 10, colors: 96 },
      { width: Math.min(width, 640), fps: 8, colors: 80 },
      { width: Math.min(width, 480), fps: 7, colors: 64 }
    ]) {
      await rm(output, { force: true });
      const filter = buildCaptionGifFilter(profile, width, captionBar.height);
      // Process one source animation cycle only. GIFs with a NETSCAPE loop
      // count of 0 are infinite; honoring that input loop would make FFmpeg
      // run forever and can exhaust the container's memory. The output GIF
      // itself remains infinitely looping.
      await runFfmpeg(["-y", ...buildCaptionGifInputArgs(input), "-i", overlay,
        "-filter_complex", filter, "-loop", "0", output]);
      lastSize = (await stat(output)).size;
      if (lastSize <= MAX_OUTPUT) return await readFile(output);
    }
    throw new RangeError("The animated caption was added, but the GIF could not be compressed below 8 MiB (" +
      (lastSize / 1048576).toFixed(1) + " MiB). Try a shorter or smaller GIF.");
  } catch (error) {
    if (error?.code === "ENOENT") throw new TypeError("Animated GIF captions need FFmpeg installed on the Avero server. The original GIF has not been changed.");
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export function getGifDimensions(buffer) {
  if (buffer.length < 10 || !/^GIF8[79]a$/.test(buffer.subarray(0, 6).toString("ascii"))) return null;
  const width = buffer.readUInt16LE(6);
  const height = buffer.readUInt16LE(8);
  return width > 0 && height > 0 ? { width, height } : null;
}

async function makeCaptionedVideo(buffer, captionBar, extension) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "avero-video-caption-"));
  try {
    const input = path.join(dir, "source" + extension);
    const overlay = path.join(dir, "caption.png");
    const output = path.join(dir, "captioned.mp4");
    await writeFile(input, buffer);
    await writeFile(overlay, captionBar.buffer);
    await runFfmpeg(["-y", "-i", input, "-loop", "1", "-i", overlay,
      "-filter_complex", "[0:v]scale=1600:-2:flags=lanczos[clip];[1:v][clip]vstack=inputs=2:shortest=1[v]",
      "-map", "[v]", "-map", "0:a?", "-t", "60", "-c:v", "libx264", "-preset", "veryfast",
      "-crf", "24", "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart", output]);
    const size = (await stat(output)).size;
    if (!size || size > MAX_OUTPUT) throw new RangeError("The captioned video exceeds the 8 MiB output limit. Try a shorter or smaller clip.");
    return await readFile(output);
  } catch (error) {
    if (error?.code === "ENOENT") throw new TypeError("Video captions need FFmpeg installed on the Avero server.");
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function addWhiteCaption(attachment, caption) {
  const type = String(attachment?.contentType ?? "").toLowerCase().split(";")[0].trim();
  const name = attachment?.name ?? "";
  const isVideo = type.startsWith("video/") || /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(name);
  if (isVideo) {
    const media = classifyMediaAttachment(attachment);
    const buffer = await downloadAttachment(attachment);
    const captionBar = await renderCaptionBar(1600, caption);
    const output = await makeCaptionedVideo(buffer, captionBar, media.extension);
    return new AttachmentBuilder(output, { name: "avero-caption.mp4" });
  }
  const buffer = await downloadAttachment(attachment);
  // Trust the file signature as well as Discord's MIME/name metadata. Discord
  // clients and mobile uploads sometimes label GIF attachments inconsistently.
  const gifDimensions = getGifDimensions(buffer);
  const isGif = Boolean(gifDimensions) || type === "image/gif" || /\.gif$/i.test(name);
  const isStaticImage = type.startsWith("image/") || /\.(png|jpe?g|webp|bmp)$/i.test(name);
  if (!isStaticImage && !isGif) throw new TypeError("Attach an image or animated GIF to add a caption.");

  // Skia's still-image decoder is not needed for GIFs and can reject some
  // otherwise valid animated GIF variants. Read the logical screen dimensions
  // directly from the GIF header and let FFmpeg decode all animation frames.
  const image = isGif ? null : await loadImage(buffer);
  const dimensions = gifDimensions ?? (image ? { width: image.width, height: image.height } : null);
  if (!dimensions?.width || !dimensions?.height || dimensions.width * dimensions.height > 60_000_000) {
    throw new RangeError("That image is too large or has invalid dimensions.");
  }
  const width = Math.min(1600, dimensions.width);
  const ratio = width / dimensions.width;
  const imageHeight = Math.round(dimensions.height * ratio);
  const captionBar = await renderCaptionBar(width, caption);

  if (isGif) {
    const output = await makeCaptionedGif(buffer, captionBar, width);
    if (output.length > MAX_OUTPUT) throw new RangeError("The captioned GIF exceeds the 8 MiB output limit.");
    return new AttachmentBuilder(output, { name: "avero-caption.gif" });
  }

  const canvas = createCanvas(width, imageHeight + captionBar.height);
  const ctx = canvas.getContext("2d");
  const barImage = await loadImage(captionBar.buffer);
  ctx.drawImage(barImage, 0, 0, width, captionBar.height);
  ctx.drawImage(image, 0, captionBar.height, width, imageHeight);
  return new AttachmentBuilder(await canvas.encode("png"), { name: "avero-caption.png" });
}

async function processMedia(attachment, action, options = {}) {
  const media = classifyMediaAttachment(attachment);
  const buffer = await downloadAttachment(attachment);
  const dir = await mkdtemp(path.join(os.tmpdir(), "avero-media-"));
  const outputExtension = action === "compress"
    ? ({ image: ".jpg", gif: ".gif", video: ".mp4", audio: ".m4a" })[media.kind]
    : ({ image: ".png", gif: ".gif", video: ".mp4" })[media.kind];
  try {
    const input = path.join(dir, "source" + media.extension);
    const output = path.join(dir, "result" + outputExtension);
    await writeFile(input, buffer);
    await runFfmpeg(buildMediaProcessingArgs(action, media, input, output, options));
    const size = (await stat(output)).size;
    if (!size || size > MAX_OUTPUT) throw new RangeError("The processed file exceeds Discord's 8 MiB output limit. Try a smaller or shorter source.");
    return new AttachmentBuilder(await readFile(output), { name: "avero-" + action + outputExtension });
  } catch (error) {
    if (error?.code === "ENOENT") throw new TypeError("This media operation needs FFmpeg installed on the Avero server.");
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function resizeImage(attachment, width, height) {
  return processMedia(attachment, "resize", { width, height });
}

async function grayscaleImage(attachment) {
  return processMedia(attachment, "grayscale");
}

export const convertCommand = Object.freeze({
  data: Object.freeze({
    name: "convert",
    description: "Convert and edit images or clips with Avero.",
    options: [
      { type: 1, name: "gif", description: "Convert an image or the first 12 seconds of a video to a GIF under 8 MiB.", options: [{ type: 11, name: "attachment", description: "Image or video to convert.", required: true }] },
      { type: 1, name: "compress", description: "Compress an image, GIF, video or audio file.", options: [{ type: 11, name: "attachment", description: "Supported image, GIF, video or audio file.", required: true }] },
      { type: 1, name: "caption", description: "Add a white caption box above an image, GIF or video.", options: [{ type: 11, name: "attachment", description: "Image, animated GIF or video to caption.", required: true }, { type: 3, name: "text", description: "Caption text.", required: true, max_length: 180 }] },
      { type: 1, name: "resize", description: "Resize an image, GIF or video to custom dimensions.", options: [{ type: 11, name: "attachment", description: "Image, GIF or video to resize.", required: true }, { type: 4, name: "width", description: "Output width (32–2048).", required: true, min_value: 32, max_value: 2048 }, { type: 4, name: "height", description: "Optional output height (32–2048).", required: false, min_value: 32, max_value: 2048 }] },
      { type: 1, name: "grayscale", description: "Make an image, GIF or video grayscale.", options: [{ type: 11, name: "attachment", description: "Image, GIF or video to edit.", required: true }] }
    ]
  }),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let action = "unknown";
    let attachment;
    let stage = "reading command options";
    try {
      action = interaction.options.getSubcommand();
      attachment = interaction.options.getAttachment("attachment", true);
      let file;
      stage = "processing " + action + " attachment";
      if (action === "gif") file = await convertGif(attachment);
      else if (action === "compress") file = await processMedia(attachment, "compress");
      else if (action === "caption") file = await addWhiteCaption(attachment, interaction.options.getString("text", true));
      else if (action === "resize") file = await resizeImage(attachment, interaction.options.getInteger("width", true), interaction.options.getInteger("height"));
      else if (action === "grayscale") file = await grayscaleImage(attachment);
      else throw new TypeError("Choose a supported conversion.");
      stage = "uploading converted attachment";
      await interaction.editReply({ content: action === "gif" ? "GIF ready · balanced compression · under 8 MiB." : action === "compress" ? "Your compressed file is ready." : "Your edited media is ready.", files: [file] });
    } catch (error) {
      // Keep the actionable Discord response concise, but never swallow the
      // underlying decoder/FFmpeg/network failure from the server logs.
      const expectedInputError = error instanceof TypeError || error instanceof RangeError;
      const log = expectedInputError ? console.warn : console.error;
      log("[Avero convert] " + (expectedInputError ? "Rejected input during " : "Failed during ") + stage + " (action=" + action +
        ", attachment=" + (attachment?.name ?? "unknown") +
        ", contentType=" + (attachment?.contentType ?? "unknown") +
        ", size=" + (attachment?.size ?? "unknown") + "):", expectedInputError ? error.message : (error?.stack ?? error));
      const message = error instanceof TypeError || error instanceof RangeError
        ? error.message
        : "Avero couldn't process that file. The error was logged; please try again or ask an admin to check the bot logs.";
      await interaction.editReply({ content: message, files: [] });
    }
  }
});
