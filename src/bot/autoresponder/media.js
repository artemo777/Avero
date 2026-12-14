import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

export const MAX_AUTORESPONSE_MEDIA_BYTES = 8 * 1024 * 1024;
const PREFIX = "__AVERO_MEDIA_V1__";
const MIME_EXTENSIONS = Object.freeze({
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov"
});
const DATA_DIRECTORY = path.resolve(process.env.AVERO_DATA_DIR || "data");
const MEDIA_DIRECTORY = path.join(DATA_DIRECTORY, "autoresponder-media");

function safeMediaName(filename) {
  return typeof filename === "string" && /^[a-f0-9-]{36}\.(png|jpg|gif|webp|mp4|webm|mov)$/.test(filename);
}

export function encodeAutoResponseContent(content, media = null) {
  const text = String(content ?? "");
  if (!media) return text;
  if (!safeMediaName(media.filename) || !Object.hasOwn(MIME_EXTENSIONS, media.mimeType)) {
    throw new TypeError("The autoresponder attachment metadata is invalid.");
  }
  const encoded = PREFIX + media.filename + "|" + media.mimeType + "\n" + text;
  if (encoded.length > 2000) throw new RangeError("The response is too long to store with this attachment.");
  return encoded;
}

export function decodeAutoResponseContent(value) {
  const raw = String(value ?? "");
  if (!raw.startsWith(PREFIX)) return { content: raw, media: null };
  const separator = raw.indexOf("\n", PREFIX.length);
  if (separator < 0) return { content: raw, media: null };
  const metadata = raw.slice(PREFIX.length, separator);
  const split = metadata.indexOf("|");
  if (split < 0) return { content: raw, media: null };
  const filename = metadata.slice(0, split);
  const mimeType = metadata.slice(split + 1);
  if (!safeMediaName(filename) || !Object.hasOwn(MIME_EXTENSIONS, mimeType)) {
    return { content: raw, media: null };
  }
  return { content: raw.slice(separator + 1), media: { filename, mimeType } };
}

export function validateAutoResponseUploadMetadata(attachment) {
  if (!attachment || typeof attachment !== "object") throw new TypeError("Choose an image, GIF, or video to attach.");
  const size = Number(attachment.size);
  if (Number.isFinite(size) && size > MAX_AUTORESPONSE_MEDIA_BYTES) {
    throw new RangeError("Attachments must be 8 MB or smaller.");
  }
  const mimeType = String(attachment.content_type ?? attachment.contentType ?? "").split(";")[0].trim().toLowerCase();
  if (!Object.hasOwn(MIME_EXTENSIONS, mimeType)) {
    throw new TypeError("Supported attachments: PNG, JPG, GIF, WEBP, MP4, WEBM, or MOV.");
  }
  return { mimeType, extension: MIME_EXTENSIONS[mimeType] };
}

function hasExpectedSignature(buffer, mimeType) {
  if (mimeType === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === "image/jpeg") return buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (mimeType === "image/gif") return buffer.subarray(0, 6).toString("ascii").match(/^GIF8[79]a$/) !== null;
  if (mimeType === "image/webp") return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  if (mimeType === "video/mp4" || mimeType === "video/quicktime") return buffer.subarray(4, 8).toString("ascii") === "ftyp";
  if (mimeType === "video/webm") return buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  return false;
}

async function readLimitedResponse(response) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_AUTORESPONSE_MEDIA_BYTES) {
    throw new RangeError("Attachments must be 8 MB or smaller.");
  }
  if (!response.body?.getReader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_AUTORESPONSE_MEDIA_BYTES) throw new RangeError("Attachments must be 8 MB or smaller.");
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_AUTORESPONSE_MEDIA_BYTES) {
        await reader.cancel().catch(() => {});
        throw new RangeError("Attachments must be 8 MB or smaller.");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export async function saveAutoResponseUpload(attachment) {
  const { mimeType, extension } = validateAutoResponseUploadMetadata(attachment);
  const source = attachment.url || attachment.proxy_url || attachment.proxyURL;
  if (!source) throw new TypeError("Discord did not provide a downloadable attachment URL.");
  const url = new URL(source);
  if (url.protocol !== "https:" || !/(^|\.)discordapp\.(com|net)$/.test(url.hostname)) {
    throw new TypeError("The uploaded attachment URL is not a trusted Discord URL.");
  }
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error("Avero could not download the uploaded attachment. Please try again.");
  const finalUrl = new URL(response.url || url.href);
  if (finalUrl.protocol !== "https:" || !/(^|\.)discordapp\.(com|net)$/.test(finalUrl.hostname)) {
    throw new TypeError("The uploaded attachment redirected to an untrusted URL.");
  }
  const buffer = await readLimitedResponse(response);
  if (!buffer.length || !hasExpectedSignature(buffer, mimeType)) {
    throw new TypeError("The uploaded file does not match its declared image or video type.");
  }
  await mkdir(MEDIA_DIRECTORY, { recursive: true });
  const filename = randomUUID() + extension;
  const destination = path.join(MEDIA_DIRECTORY, filename);
  await writeFile(destination, buffer, { flag: "wx", mode: 0o600 });
  return { filename, mimeType };
}

export function getAutoResponseMediaPath(media) {
  if (!media || !safeMediaName(media.filename) || !Object.hasOwn(MIME_EXTENSIONS, media.mimeType)) return null;
  const destination = path.join(MEDIA_DIRECTORY, media.filename);
  return existsSync(destination) ? destination : null;
}

export async function deleteAutoResponseMedia(media) {
  if (!media || !safeMediaName(media.filename)) return;
  await unlink(path.join(MEDIA_DIRECTORY, media.filename)).catch((error) => {
    if (error?.code !== "ENOENT") throw error;
  });
}
