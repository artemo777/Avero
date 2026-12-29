import { AttachmentBuilder, MessageFlags } from "discord.js";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import * as ort from "onnxruntime-node";

const MAX_INPUT = 32 * 1024 * 1024;
const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_SIDE = 2048;
const SIDE = 320;
const MODEL_BYTES = 4574861;
const MODEL_HASH = "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8";
const MODEL_URL = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx";
const HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
let queue = Promise.resolve();

export function buildSessionOptions() {
  return { executionProviders: ["cpu"], graphOptimizationLevel: "basic", executionMode: "sequential", intraOpNumThreads: 1, interOpNumThreads: 1 };
}

export function buildInputTensor(data) {
  const plane = SIDE * SIDE;
  const values = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) {
    const p = i * 4;
    values[i] = (data[p] / 255 - 0.485) / 0.229;
    values[plane + i] = (data[p + 1] / 255 - 0.456) / 0.224;
    values[plane * 2 + i] = (data[p + 2] / 255 - 0.406) / 0.225;
  }
  return new ort.Tensor("float32", values, [1, 3, SIDE, SIDE]);
}

export function normalizeMask(values) {
  let min = Infinity, max = -Infinity;
  for (const value of values) { min = Math.min(min, value); max = Math.max(max, value); }
  const range = max - min;
  return Uint8ClampedArray.from(values, value => range > 1e-8 ? Math.round((value - min) * 255 / range) : 0);
}

async function downloadModel(file) {
  const response = await fetch(MODEL_URL, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error("Could not download the local background-removal model.");
  const model = Buffer.from(await response.arrayBuffer());
  if (model.length !== MODEL_BYTES || createHash("sha256").update(model).digest("hex") !== MODEL_HASH) {
    throw new Error("The background-removal model failed its integrity check.");
  }
  await writeFile(file, model, { flag: "wx" });
}

async function processImage(attachment) {
  if (!attachment?.url) throw new TypeError("Attach a PNG, JPG or WebP image to /removebg.");
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !HOSTS.has(url.hostname)) throw new TypeError("Only files uploaded directly to Discord are supported.");
  if (attachment.size > MAX_INPUT) throw new RangeError("The source image must be 32 MiB or smaller.");
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!response.ok) throw new Error("Avero couldn't download that Discord attachment.");
  const source = Buffer.from(await response.arrayBuffer());
  if (!source.length || source.length > MAX_INPUT) throw new RangeError("The source image must be 32 MiB or smaller.");
  const name = String(attachment.name ?? "").toLowerCase();
  const type = String(attachment.contentType ?? "").toLowerCase().split(";")[0];
  const png = source.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = source[0] === 255 && source[1] === 216 && source[2] === 255;
  const webp = source.subarray(0, 4).toString() === "RIFF" && source.subarray(8, 12).toString() === "WEBP";
  if (!(png || jpeg || webp || ["image/png","image/jpeg","image/webp"].includes(type) || /\.(png|jpe?g|webp)$/.test(name))) {
    throw new TypeError("Use a PNG, JPG or WebP image. GIFs and videos aren't supported.");
  }

  const dir = await mkdtemp(path.join(os.tmpdir(), "avero-removebg-"));
  let session;
  try {
    const modelPath = path.join(dir, "u2netp.onnx");
    await downloadModel(modelPath);
    const image = await loadImage(source);
    if (!image.width || !image.height || image.width * image.height > 16_000_000) {
      throw new RangeError("The image must be smaller than 16 megapixels.");
    }
    const scale = Math.min(1, MAX_SIDE / image.width, MAX_SIDE / image.height);
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, width, height);
    const original = ctx.getImageData(0, 0, width, height);

    const small = createCanvas(SIDE, SIDE);
    const smallCtx = small.getContext("2d");
    smallCtx.drawImage(canvas, 0, 0, SIDE, SIDE);
    const tensor = buildInputTensor(smallCtx.getImageData(0, 0, SIDE, SIDE).data);
    session = await ort.InferenceSession.create(modelPath, buildSessionOptions());
    const result = await session.run({ [session.inputNames[0]]: tensor });
    const prediction = result[session.outputNames[0]]?.data;
    if (!prediction || prediction.length !== SIDE * SIDE) throw new Error("The model returned an invalid foreground mask.");

    const mask = createCanvas(SIDE, SIDE);
    const maskCtx = mask.getContext("2d");
    const maskData = maskCtx.createImageData(SIDE, SIDE);
    const alpha = normalizeMask(prediction);
    for (let i = 0; i < alpha.length; i += 1) {
      const p = i * 4;
      maskData.data[p] = maskData.data[p + 1] = maskData.data[p + 2] = 255;
      maskData.data[p + 3] = alpha[i];
    }
    maskCtx.putImageData(maskData, 0, 0);
    const scaledMask = createCanvas(width, height);
    const scaledCtx = scaledMask.getContext("2d");
    scaledCtx.drawImage(mask, 0, 0, width, height);
    const maskPixels = scaledCtx.getImageData(0, 0, width, height).data;
    for (let i = 3; i < original.data.length; i += 4) original.data[i] = Math.round(original.data[i] * maskPixels[i] / 255);
    ctx.putImageData(original, 0, 0);
    const output = canvas.toBuffer("image/png");
    if (output.length > MAX_OUTPUT) throw new RangeError("The transparent PNG exceeds Discord's 8 MiB upload limit. Try a smaller image.");
    return new AttachmentBuilder(output, { name: "avero-transparent.png" });
  } finally {
    if (session) await session.release().catch(() => {});
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export const removeBgCommand = Object.freeze({
  data: Object.freeze({ name: "removebg", description: "Remove an image background locally using CPU processing.", options: [{
    type: 11, name: "attachment", description: "PNG, JPG or WebP image (max 32 MiB).", required: true
  }]}),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const run = () => processImage(interaction.options.getAttachment("attachment", true));
    const task = queue.then(run, run);
    queue = task.then(() => undefined, () => undefined);
    try {
      const file = await task;
      await interaction.editReply({ content: "Background removed locally. Jobs run one at a time using one CPU thread. The model and media are kept in a temporary job folder and deleted after processing.", files: [file] });
    } catch (error) {
      const expected = error instanceof TypeError || error instanceof RangeError;
      (expected ? console.warn : console.error)("[Avero removebg] " + (expected ? error.message : (error?.stack ?? error)));
      await interaction.editReply({ content: expected ? error.message : "Avero couldn't remove that background. Check the server logs and try again.", files: [] });
    }
  }
});
