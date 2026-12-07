import crypto from "node:crypto";
import { getServerEnv } from "@/lib/env";

const PREFIX = "v1:";

function resolveKey(rawKey?: string): Buffer {
  const source = rawKey ?? getServerEnv().ENCRYPTION_KEY;
  if (!source) {
    throw new Error("ENCRYPTION_KEY is required for token encryption");
  }
  if (/^[0-9a-fA-F]{64}$/.test(source)) {
    return Buffer.from(source, "hex");
  }
  const b64 = Buffer.from(source, "base64");
  if (b64.length === 32) {
    return b64;
  }
  return crypto.createHash("sha256").update(source).digest();
}

/**
 * Encrypt persisted OAuth tokens at rest using AES-256-GCM (ADR-010).
 */
export function encryptToken(plaintext: string, overrideKey?: string): string {
  const key = resolveKey(overrideKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

/**
 * Decrypt persisted OAuth tokens encrypted with encryptToken (ADR-010).
 */
export function decryptToken(payload: string, overrideKey?: string): string {
  if (!payload.startsWith(PREFIX)) {
    throw new Error("Unsupported encrypted token format");
  }
  const rest = payload.slice(PREFIX.length);
  const parts = rest.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted token payload");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = resolveKey(overrideKey);
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const encrypted = Buffer.from(dataB64, "base64url");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

/** One-way SHA-256 hash for compliance account deletion tombstones (ADR-025). */
export function hashUserIdForTombstone(userId: string): string {
  return crypto.createHash("sha256").update(userId).digest("hex");
}
