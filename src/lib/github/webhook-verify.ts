import crypto from "node:crypto";

/**
 * Verify GitHub HMAC-SHA256 webhook signature against raw request bytes (ADR-027).
 */
export function verifyGitHubWebhookSignature(
  rawBody: Uint8Array | Buffer,
  signatureHeader: string | null,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;
  if (!signatureHeader.startsWith("sha256=")) return false;

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  const expected = Buffer.from(`sha256=${expectedHex}`, "utf8");
  const actual = Buffer.from(signatureHeader.trim(), "utf8");

  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}
