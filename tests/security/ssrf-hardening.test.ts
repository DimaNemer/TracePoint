import { describe, expect, it } from "vitest";

import {
  isPublicIp,
  validatePublicUrl,
  UnsafeUrlError,
} from "../../lib/security/ssrf";

describe("Additional SSRF protection", () => {
  it.each([
    "0.0.0.1",
    "100.64.0.1",
    "192.0.0.1",
    "192.0.2.1",
    "192.88.99.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "240.0.0.1",
    "2001:db8::1",
    "2002::1",
    "3fff::1",
    "::ffff:127.0.0.1",
    "::ffff:192.168.1.1",
    "64:ff9b::1",
  ])("rejects restricted IP %s", (address) => {
    expect(isPublicIp(address)).toBe(false);
  });

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
  ])("accepts public IP %s", (address) => {
    expect(isPublicIp(address)).toBe(true);
  });

  it("rejects URL fragments", async () => {
    await expect(
      validatePublicUrl(
        "https://example.com/api#section"
      )
    ).rejects.toThrow(UnsafeUrlError);
  });
});