import { AttachmentBuilder, MessageFlags } from "discord.js";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";

const MAX_INPUT = 32 * 1024 * 1024;
const MAX_GEMINI_IMAGE_INPUT = 7 * 1024 * 1024;
const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_FRAMES = 8;
const MAX_DURATION_SECONDS = 4;
const DISCORD_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

export function parseGeminiImageResponse(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  const image = parts.find((part) => part?.inlineData?.data && String(part.inlineData.mimeType ?? "").startsWith("image/"));
  if (!image) {
    const reason = payload?.promptFeedback?.blockReason ?? payload?.candidates?.[0]?.finishReason ?? "no image returned";
    throw new Error("Gemini did not return an edited image (" + reason + "). Try a different image.");
  }
  return { mimeType: image.inlineData.mimeType, buffer: Buffer.from(image.inlineData.data, "base64") };
}

export function buildGeminiRemoveBackgroundPrompt() {
  return "Remove only the background from this image. Keep the foreground subject exactly as shown: preserve its identity, shape, pose, colors, texture, edges, details, and framing. Do not redraw, replace, add, or stylize the subject. Return a PNG with a genuinely transparent alpha background, with no checkerboard, white, gray, or colored fill.";
}

export function buildFrameExtractionArgs(input, outputPattern) {
  return ["-y", "-i", input, "-t", String(MAX_DURATION_SECONDS), "-vf", "fps=2,scale=768:-2:flags=lanczos", "-q:v", "4", "-frames:v", String(MAX_FRAMES), outputPattern];
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 90000);
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-3000); });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error("FFmpeg exited with code " + code + ". " + stderr));
    });
  });
}

async function downloadAttachment(attachment) {
  if (!attachment?.url) throw new TypeError("Attach an image, GIF or video to /removebg.");
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !DISCORD_HOSTS.has(url.hostname)) throw new TypeError("Only files uploaded directly to Discord are supported.");
  if (attachment.size > MAX_INPUT) throw new RangeError("The source file must be 32 MiB or smaller.");
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!response.ok) throw new Error("Avero couldn't download that Discord attachment.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_INPUT) throw new RangeError("The source file must be 32 MiB or smaller.");
  return buffer;
}

async function callGeminiRemoveBackground(buffer, mimeType) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new TypeError("Background removal isn't configured: GEMINI_API_KEY is missing on the Avero server.");
  const model = (process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image").trim();
  if (!/^[a-zA-Z0-9._-]{3,100}$/.test(model)) throw new TypeError("GEMINI_IMAGE_MODEL contains an invalid model name.");
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        { text: buildGeminiRemoveBackgroundPrompt() },
        { inlineData: { mimeType, data: buffer.toString("base64") } }
      ] }],
      generationConfig: {
        responseModalities: ["IMAGE"],
        imageConfig: { imageSize: "1K", background: "TRANSPARENT" }
      }
    })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.message || ("Gemini API returned HTTP " + response.status);
    if (response.status === 429) throw new Error("Gemini is rate-limited right now. Wait a little and try again.");
    if (response.status === 401 || response.status === 403) throw new Error("Gemini rejected the server API key or model access. Check GEMINI_API_KEY and GEMINI_IMAGE_MODEL in the host settings.");
    throw new Error("Gemini background removal failed: " + String(message).slice(0, 400));
  }
  const image = parseGeminiImageResponse(payload);
  if (image.mimeType !== "image/png") throw new Error("Gemini returned " + image.mimeType + " instead of a transparent PNG.");
  const decoded = await loadImage(image.buffer);
  if (!decoded.width || !decoded.height || decoded.width * decoded.height > 16_000_000) throw new RangeError("Gemini returned an image with invalid or excessive dimensions.");
  const canvas = createCanvas(decoded.width, decoded.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(decoded, 0, 0);
  const pixels = ctx.getImageData(0, 0, decoded.width, decoded.height).data;
  let hasTransparency = false;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] < 250) { hasTransparency = true; break; }
  }
  if (!hasTransparency) throw new Error("Gemini returned an image without transparent pixels. Nothing was uploaded; try again or use a clearer subject/background.");
  return image.buffer;
}

function getMimeType(attachment, buffer) {
  const name = String(attachment?.name ?? "").toLowerCase();
  const type = String(attachment?.contentType ?? "").toLowerCase().split(";")[0].trim();
  if (buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  if ((buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) || type === "image/jpeg" || /\\.jpe?g$/.test(name)) return "image/jpeg";
  if (type === "image/webp" || /\.webp$/.test(name)) return "image/webp";
  throw new TypeError("Use a PNG, JPG or WebP image, GIF, MP4, MOV or WebM video.");
}

async function removeBgFromAnimation(attachment, source, kind) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "avero-removebg-"));
  try {
    const inputExt = kind === "gif" ? ".gif" : (path.extname(attachment.name || "") || ".mp4");
    const input = path.join(dir, "source" + inputExt);
    const pattern = path.join(dir, "frame-%03d.jpg");
    await writeFile(input, source);
    await runFfmpeg(buildFrameExtractionArgs(input, pattern));
    const frames = (await readdir(dir)).filter((name) => /^frame-\\d{3}\\.jpg$/.test(name)).sort();
    if (!frames.length) throw new TypeError("Avero couldn't read any frames from that animation.");
    const processed = [];
    for (const name of frames) {
      const frame = await readFile(path.join(dir, name));
      processed.push(await callGeminiRemoveBackground(frame, "image/jpeg"));
    }
    const output = path.join(dir, kind === "gif" ? "result.gif" : "result.webm");
    const sequence = path.join(dir, "out-%03d.png");
    for (let i = 0; i < processed.length; i += 1) await writeFile(sequence.replace("%03d", String(i + 1).padStart(3, "0")), processed[i]);
    if (kind === "gif") {
      await runFfmpeg(["-y", "-framerate", "2", "-i", sequence, "-vf", "split[s0][s1];[s0]palettegen=reserve_transparent=1[p];[s1][p]paletteuse", "-loop", "0", output]);
    } else {
      await runFfmpeg(["-y", "-framerate", "2", "-i", sequence, "-i", input, "-map", "0:v:0", "-map", "1:a?", "-t", String(MAX_DURATION_SECONDS), "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-deadline", "realtime", "-cpu-used", "5", "-b:v", "0", "-crf", "34", "-c:a", "libopus", "-shortest", output]);
    }
    const size = (await stat(output)).size;
    if (!size || size > MAX_OUTPUT) throw new RangeError("The processed animation exceeds Discord's 8 MiB upload limit. Try a shorter or smaller source.");
    return await readFile(output);
  } catch (error) {
    if (error?.code === "ENOENT") throw new TypeError("GIF and video background removal needs FFmpeg installed on the Avero server.");
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function removeBackground(attachment) {
  const source = await downloadAttachment(attachment);
  const name = String(attachment.name ?? "").toLowerCase();
  const type = String(attachment.contentType ?? "").toLowerCase().split(";")[0].trim();
  const isGif = type === "image/gif" || name.endsWith(".gif") || source.subarray(0, 6).toString("ascii").startsWith("GIF8");
  const isVideo = type.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v)$/.test(name);
  if (isGif || isVideo) {
    const output = await removeBgFromAnimation(attachment, source, isGif ? "gif" : "video");
    return new AttachmentBuilder(output, { name: isGif ? "avero-transparent.gif" : "avero-transparent.webm" });
  }
  const mimeType = getMimeType(attachment, source);
  if (source.length > MAX_GEMINI_IMAGE_INPUT) throw new RangeError("Gemini image uploads must be 7 MiB or smaller. Resize or compress this image and try again.");
  const output = await callGeminiRemoveBackground(source, mimeType);
  if (output.length > MAX_OUTPUT) throw new RangeError("The transparent PNG exceeds Discord's 8 MiB upload limit. Try a smaller source image.");
  return new AttachmentBuilder(output, { name: "avero-transparent.png" });
}

export const removeBgCommand = Object.freeze({
  data: Object.freeze({
    name: "removebg",
    description: "Remove the background from an image, GIF or short video with Gemini.",
    options: [{ type: 11, name: "attachment", description: "PNG, JPG, WebP, GIF or short MP4/MOV/WebM clip (max 4 seconds).", required: true }]
  }),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let attachment;
    try {
      attachment = interaction.options.getAttachment("attachment", true);
      const file = await removeBackground(attachment);
      await interaction.editReply({
        content: "Background removal complete with Gemini. Animated clips are sampled at 2 frames per second (up to 8 frames / 4 seconds).",
        files: [file]
      });
    } catch (error) {
      const expected = error instanceof TypeError || error instanceof RangeError;
      (expected ? console.warn : console.error)("[Avero removebg] " + (expected ? error.message : (error?.stack ?? error)));
      await interaction.editReply({
        content: expected ? error.message : "Avero couldn't remove that background. Check the server logs and try again.",
        files: []
      });
    }
  }
});
