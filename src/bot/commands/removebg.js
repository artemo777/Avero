import { AttachmentBuilder, MessageFlags } from "discord.js";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_INPUT = 32 * 1024 * 1024;
const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_FRAMES = 4;
const MAX_DURATION_SECONDS = 4;
const DISCORD_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const WORKER_PATH = fileURLToPath(new URL("../../../scripts/remove-background.py", import.meta.url));

let processingQueue = Promise.resolve();

export function buildFrameExtractionArgs(input, outputPattern) {
  return [
    "-y", "-threads", "1", "-i", input, "-t", String(MAX_DURATION_SECONDS),
    "-vf", "fps=1,scale=640:640:force_original_aspect_ratio=decrease:flags=lanczos",
    "-q:v", "5", "-frames:v", String(MAX_FRAMES), outputPattern
  ];
}

export function buildLocalWorkerEnv(base = process.env, modelDir = "/tmp/avero-removebg-model") {
  return {
    ...base,
    REMBG_HOME: modelDir,
    OMP_NUM_THREADS: "1",
    OPENBLAS_NUM_THREADS: "1",
    MKL_NUM_THREADS: "1",
    NUMEXPR_NUM_THREADS: "1",
    PYTHONDONTWRITEBYTECODE: "1"
  };
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "ignore", "pipe"],
      timeout: options.timeoutMs ?? 120000,
      ...Object.fromEntries(Object.entries(options).filter(([key]) => key !== "timeoutMs"))
    });
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), options.timeoutMs ?? 120000);
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-3000); });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(command + " exited with code " + code + ". " + stderr));
    });
  });
}

function runFfmpeg(args) {
  return runProcess("ffmpeg", args, { timeoutMs: 90000 }).catch((error) => {
    if (error?.code === "ENOENT") {
      throw new TypeError("GIF and video background removal needs FFmpeg installed on the Avero server.");
    }
    throw error;
  });
}

async function downloadAttachment(attachment) {
  if (!attachment?.url) throw new TypeError("Attach an image, GIF or video to /removebg.");
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !DISCORD_HOSTS.has(url.hostname)) {
    throw new TypeError("Only files uploaded directly to Discord are supported.");
  }
  if (attachment.size > MAX_INPUT) throw new RangeError("The source file must be 32 MiB or smaller.");
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!response.ok) throw new Error("Avero couldn't download that Discord attachment.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_INPUT) throw new RangeError("The source file must be 32 MiB or smaller.");
  return buffer;
}

async function runLocalBackgroundRemoval(inputPaths, outputPaths) {
  const jobDir = await mkdtemp(path.join(os.tmpdir(), "avero-removebg-"));
  const modelDir = path.join(jobDir, "model");
  const python = process.env.PYTHON_EXECUTABLE || "python3";
  const args = ["-B", WORKER_PATH];
  for (let i = 0; i < inputPaths.length; i += 1) args.push(inputPaths[i], outputPaths[i]);
  const run = async () => {
    try {
      await runProcess(python, args, {
        env: buildLocalWorkerEnv(process.env, modelDir),
        timeoutMs: 180000
      });
      return await Promise.all(outputPaths.map((file) => readFile(file)));
    } catch (error) {
      if (error?.code === "ENOENT") {
        throw new TypeError("Local background removal needs Python 3 and the packages in requirements-removebg.txt installed on the server.");
      }
      throw error;
    } finally {
      await rm(jobDir, { recursive: true, force: true }).catch(() => {});
    }
  };
  const result = processingQueue.then(run, run);
  processingQueue = result.then(() => undefined, () => undefined);
  return result;
}

function getImageKind(attachment, buffer) {
  const name = String(attachment?.name ?? "").toLowerCase();
  const type = String(attachment?.contentType ?? "").toLowerCase().split(";")[0].trim();
  if (buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image";
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "image";
  if (type === "image/png" || type === "image/jpeg" || type === "image/webp" || /\.(png|jpe?g|webp)$/.test(name)) return "image";
  if (type === "image/gif" || name.endsWith(".gif") || buffer.subarray(0, 6).toString("ascii").startsWith("GIF8")) return "gif";
  if (type.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v)$/.test(name)) return "video";
  throw new TypeError("Use a PNG, JPG, WebP image, GIF, or short MP4/MOV/WebM video.");
}

async function removeBgFromAnimation(attachment, source, kind) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "avero-removebg-media-"));
  try {
    const inputExt = kind === "gif" ? ".gif" : (path.extname(attachment.name || "") || ".mp4");
    const input = path.join(dir, "source" + inputExt);
    const pattern = path.join(dir, "frame-%03d.jpg");
    await writeFile(input, source);
    await runFfmpeg(buildFrameExtractionArgs(input, pattern));
    const frames = (await readdir(dir)).filter((name) => /^frame-\d{3}\.jpg$/.test(name)).sort().slice(0, MAX_FRAMES);
    if (!frames.length) throw new TypeError("Avero couldn't read any frames from that animation.");
    const inputPaths = frames.map((name) => path.join(dir, name));
    const outputPaths = frames.map((_, index) => path.join(dir, "transparent-" + String(index + 1).padStart(3, "0") + ".png"));
    await runLocalBackgroundRemoval(inputPaths, outputPaths);
    const output = path.join(dir, kind === "gif" ? "result.gif" : "result.webm");
    const sequence = path.join(dir, "transparent-%03d.png");
    if (kind === "gif") {
      await runFfmpeg([
        "-y", "-threads", "1", "-framerate", "1", "-start_number", "1", "-i", sequence,
        "-vf", "split[s0][s1];[s0]palettegen=reserve_transparent=1[p];[s1][p]paletteuse",
        "-loop", "0", output
      ]);
    } else {
      await runFfmpeg([
        "-y", "-threads", "1", "-framerate", "1", "-start_number", "1", "-i", sequence, "-i", input,
        "-map", "0:v:0", "-map", "1:a?", "-t", String(MAX_DURATION_SECONDS),
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0",
        "-deadline", "realtime", "-cpu-used", "5", "-b:v", "0", "-crf", "36",
        "-c:a", "libopus", "-shortest", output
      ]);
    }
    const size = (await stat(output)).size;
    if (!size || size > MAX_OUTPUT) throw new RangeError("The processed animation exceeds Discord's 8 MiB upload limit. Try a shorter or smaller source.");
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function removeBackground(attachment) {
  const source = await downloadAttachment(attachment);
  const kind = getImageKind(attachment, source);
  if (kind !== "image") {
    const output = await removeBgFromAnimation(attachment, source, kind);
    return new AttachmentBuilder(output, { name: kind === "gif" ? "avero-transparent.gif" : "avero-transparent.webm" });
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), "avero-removebg-image-"));
  try {
    const input = path.join(dir, "source");
    const output = path.join(dir, "transparent.png");
    await writeFile(input, source);
    const [result] = await runLocalBackgroundRemoval([input], [output]);
    if (result.length > MAX_OUTPUT) throw new RangeError("The transparent PNG exceeds Discord's 8 MiB upload limit. Try a smaller source image.");
    return new AttachmentBuilder(result, { name: "avero-transparent.png" });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export const removeBgCommand = Object.freeze({
  data: Object.freeze({
    name: "removebg",
    description: "Remove a background locally using low-resource CPU processing.",
    options: [{
      type: 11,
      name: "attachment",
      description: "PNG, JPG, WebP, GIF or short MP4/MOV/WebM clip (max 4 seconds).",
      required: true
    }]
  }),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const attachment = interaction.options.getAttachment("attachment", true);
      const file = await removeBackground(attachment);
      await interaction.editReply({
        content: "Background removed locally on Avero's server. Processing is limited to one job at a time; images are resized to 1024 px and animations to four sampled frames. Temporary media and model files are deleted after processing.",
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
