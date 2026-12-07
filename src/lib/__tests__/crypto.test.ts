import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken, hashUserIdForTombstone } from "@/lib/crypto";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("AES-256-GCM token encryption", () => {
  it("encrypts and decrypts OAuth tokens cleanly", () => {
    const token = "gho_superSecretToken12345";
    const encrypted = encryptToken(token, TEST_KEY);
    expect(encrypted).not.toContain(token);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(decryptToken(encrypted, TEST_KEY)).toBe(token);
  });

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptToken("gho_secret", TEST_KEY);
    const parts = encrypted.split(".");
    const tampered = `${parts[0]}.${parts[1]}.AAAA`;
    expect(() => decryptToken(tampered, TEST_KEY)).toThrow();
  });

  it("produces deterministic sha256 tombstones", () => {
    const h1 = hashUserIdForTombstone("11111111-1111-4111-8111-111111111111");
    const h2 = hashUserIdForTombstone("11111111-1111-4111-8111-111111111111");
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });
});
