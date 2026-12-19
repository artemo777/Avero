import assert from "node:assert/strict";
import test from "node:test";
import { classifyMediaAttachment, buildMediaProcessingArgs } from "../src/bot/commands/media-processing.js";

test("classifies common image, GIF, video and audio formats", () => {
  assert.deepEqual(classifyMediaAttachment({ name: "photo.webp", contentType: "image/webp" }), { kind: "image", extension: ".webp" });
  assert.deepEqual(classifyMediaAttachment({ name: "loop.gif", contentType: "image/gif" }), { kind: "gif", extension: ".gif" });
  assert.deepEqual(classifyMediaAttachment({ name: "clip.mp4", contentType: "video/mp4" }), { kind: "video", extension: ".mp4" });
  assert.deepEqual(classifyMediaAttachment({ name: "track.flac", contentType: "audio/flac" }), { kind: "audio", extension: ".flac" });
});

test("rejects unsupported and ambiguous formats with actionable errors", () => {
  assert.throws(() => classifyMediaAttachment({ name: "archive.zip", contentType: "application/zip" }), /file type isn't supported/);
  assert.throws(() => classifyMediaAttachment({ name: "clip.unknown", contentType: "video/unknown" }), /Use MP4/);
});

test("builds safe audio and video compression arguments", () => {
  const audio = buildMediaProcessingArgs("compress", { kind: "audio" }, "/tmp/in.mp3", "/tmp/out.m4a");
  assert.ok(audio.includes("128k"));
  assert.ok(audio.includes("/tmp/out.m4a"));
  const video = buildMediaProcessingArgs("compress", { kind: "video" }, "/tmp/in.mp4", "/tmp/out.mp4");
  assert.ok(video.includes("libx264"));
  assert.ok(video.includes("60"));
  assert.ok(video.includes("-map"));
});

test("keeps animated GIF processing on the palette-based FFmpeg path", () => {
  const args = buildMediaProcessingArgs("grayscale", { kind: "gif" }, "/tmp/in.gif", "/tmp/out.gif");
  assert.ok(args.includes("-ignore_loop"));
  assert.ok(args.includes("-filter_complex"));
  assert.ok(args.some((value) => value.includes("palettegen")));
  assert.ok(args.includes("-loop"));
});

test("builds resize filters for images and video without shell interpolation", () => {
  const image = buildMediaProcessingArgs("resize", { kind: "image" }, "/tmp/in.png", "/tmp/out.png", { width: 640 });
  assert.ok(image.some((value) => value.includes("scale=640:-1")));
  const video = buildMediaProcessingArgs("grayscale", { kind: "video" }, "/tmp/in.mp4", "/tmp/out.mp4");
  assert.ok(video.some((value) => value.includes("hue=s=0")));
  assert.ok(!video.join(" ").includes(";"));
});
