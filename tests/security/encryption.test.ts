import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
} from "vitest";

import { randomBytes } from "node:crypto";
import { encrypt, decrypt } from "../../lib/security/encryption";

describe("Monitor encryption", () => {
  const sensitiveData = JSON.stringify({
    Authorization: "Bearer test-secret-token",
  });

  beforeEach(() => {
    vi.stubEnv(
      "MONITOR_ENCRYPTION_KEY",
      randomBytes(32).toString("base64")
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("encrypts sensitive data", () => {
    const encrypted = encrypt(sensitiveData);

    expect(encrypted).not.toBe(sensitiveData);
    expect(encrypted).not.toContain("test-secret-token");
  });

  it("decrypts data to its original value", () => {
    const encrypted = encrypt(sensitiveData);

    expect(decrypt(encrypted)).toBe(sensitiveData);
  });

  it("produces different ciphertext for the same input", () => {
    const first = encrypt(sensitiveData);
    const second = encrypt(sensitiveData);

    expect(first).not.toBe(second);
  });

  it("rejects tampered encrypted data", () => {
    const encrypted = encrypt(sensitiveData);
    const parts = encrypted.split(":");

    const ciphertext = Buffer.from(parts[3], "base64");

    ciphertext[0] ^= 1;

    parts[3] = ciphertext.toString("base64");

    const tampered = parts.join(":");

    expect(() => decrypt(tampered)).toThrow();
  });

  it("rejects decryption with the wrong key", () => {
    const encrypted = encrypt(sensitiveData);

    vi.stubEnv(
      "MONITOR_ENCRYPTION_KEY",
      randomBytes(32).toString("base64")
    );

    expect(() => decrypt(encrypted)).toThrow();
  });

  it("rejects a missing encryption key", () => {
    vi.stubEnv("MONITOR_ENCRYPTION_KEY", undefined);

    expect(() => encrypt(sensitiveData)).toThrow(
      "MONITOR_ENCRYPTION_KEY is missing"
    );
  });

  it("rejects an invalid encryption key", () => {
    vi.stubEnv("MONITOR_ENCRYPTION_KEY", "invalid-key");

    expect(() => encrypt(sensitiveData)).toThrow(
      "Invalid encryption key length"
    );
  });

  it("rejects an invalid encrypted payload", () => {
    expect(() => decrypt("invalid-payload")).toThrow(
      "Invalid encrypted payload"
    );
  });

  it("rejects an unsupported encryption version", () => {
    const encrypted = encrypt(sensitiveData);
    const unsupported = encrypted.replace(/^v1:/, "v2:");

    expect(() => decrypt(unsupported)).toThrow(
      "Unsupported encryption version"
    );
  });
});