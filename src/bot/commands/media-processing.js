const EXTENSIONS = Object.freeze({
  image: new Set([".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"]),
  gif: new Set([".gif"]),
  video: new Set([".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"]),
  audio: new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg", ".opus", ".flac"])
});

export function classifyMediaAttachment(attachment) {
  const name = String(attachment?.name ?? "");
  const extension = name.slice(name.lastIndexOf(".")).toLowerCase();
  const type = String(attachment?.contentType ?? "").toLowerCase().split(";")[0].trim();
  if (EXTENSIONS.gif.has(extension) || type === "image/gif") return { kind: "gif", extension: ".gif" };
  if (EXTENSIONS.video.has(extension) || type.startsWith("video/")) {
    if (!EXTENSIONS.video.has(extension)) throw new TypeError("Use MP4, MOV, WebM, MKV, AVI or M4V video files.");
    return { kind: "video", extension };
  }
  if (EXTENSIONS.audio.has(extension) || type.startsWith("audio/")) {
    if (!EXTENSIONS.audio.has(extension)) throw new TypeError("Use MP3, WAV, M4A, AAC, OGG, OPUS or FLAC audio files.");
    return { kind: "audio", extension };
  }
  if (EXTENSIONS.image.has(extension) || type.startsWith("image/")) {
    if (!EXTENSIONS.image.has(extension)) throw new TypeError("Use PNG, JPG, WebP, BMP or TIFF images.");
    return { kind: "image", extension };
  }
  throw new TypeError("That file type isn't supported. Try a common image, GIF, video or audio format.");
}

export function buildMediaProcessingArgs(action, media, input, output, options = {}) {
  const { kind } = media;
  if (action === "compress") {
    if (kind === "audio") return ["-y", "-i", input, "-vn", "-c:a", "aac", "-b:a", "128k", output];
    if (kind === "video") return ["-y", "-i", input, "-t", "60", "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", output];
    if (kind === "gif") return ["-y", "-ignore_loop", "1", "-i", input, "-filter_complex", "[0:v]fps=12,scale=800:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer", "-loop", "0", output];
    return ["-y", "-i", input, "-frames:v", "1", "-q:v", "5", output];
  }
  if (action === "resize" || action === "grayscale") {
    if (kind === "audio") throw new TypeError("Audio files support compression only; resize and grayscale require an image, GIF or video.");
    const width = Math.max(32, Math.min(2048, Number(options.width) || 1024));
    const height = options.height ? Math.max(32, Math.min(2048, Number(options.height))) : -1;
    const filters = [];
    if (action === "resize") filters.push("scale=" + width + ":" + height + ":flags=lanczos");
    if (action === "grayscale") filters.push("hue=s=0");
    if (kind === "video") return ["-y", "-i", input, "-t", "60", "-vf", filters.join(","), "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", output];
    if (kind === "gif") return ["-y", "-ignore_loop", "1", "-i", input, "-filter_complex", "[0:v]" + filters.join(",") + ",split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse", "-loop", "0", output];
    return ["-y", "-i", input, "-frames:v", "1", "-vf", filters.join(",") || "null", output];
  }
  throw new TypeError("Unsupported media operation.");
}
