import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey() {
  const raw = process.env.CREATOR_TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("CREATOR_TOKEN_ENCRYPTION_KEY must be configured before connecting creator accounts.");
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("CREATOR_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

export function assertCreatorTokenEncryptionReady() { encryptionKey(); return true; }

export function encryptCreatorToken(value) {
  if (typeof value !== "string" || !value) throw new TypeError("A non-empty platform token is required.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptCreatorToken(value) {
  if (typeof value !== "string") throw new TypeError("An encrypted platform token is required.");
  const [version, iv, tag, payload] = value.split(".");
  if (version !== "v1" || !iv || !tag || !payload) throw new Error("Unsupported encrypted creator token format.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(payload, "base64url")), decipher.final()]).toString("utf8");
}
