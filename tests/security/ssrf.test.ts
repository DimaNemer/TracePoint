import { describe, it, expect, vi } from "vitest";
import { lookup } from "node:dns/promises";

import {
  isPublicIp,
  validatePublicUrl,
  UnsafeUrlError,
} from "../../lib/security/ssrf";

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(),
}));
const mockedLookup = vi.mocked(
  lookup as (
    hostname: string,
    options: { all: true; verbatim: boolean }
  ) => Promise<{ address: string; family: number }[]>
);
describe("IP address validation", () => {
  it.each([
    "127.0.0.1",
    "192.168.1.1",
    "10.0.0.1",
    "172.16.0.1",
    "169.254.169.254",
    "0.0.0.0",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
  ])("blocks non-public IP %s", (ip) => {
    expect(isPublicIp(ip)).toBe(false);
  });

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "2606:4700:4700::1111",
  ])("allows public IP %s", (ip) => {
    expect(isPublicIp(ip)).toBe(true);
  });

  it("rejects invalid IP addresses", () => {
    expect(isPublicIp("invalid-ip")).toBe(false);
  });
});

describe("URL security validation", () => {
  it.each([
    "http://example.com",
    "https://localhost",
    "https://127.0.0.1",
    "https://192.168.1.1",
    "https://[::1]",
    "https://user:password@example.com",
    "https://example.com:8080",
    "invalid-url",
  ])("rejects unsafe URL %s", async (url) => {
    await expect(
      validatePublicUrl(url)
    ).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("allows a domain resolving to a public IP", async () => {
   mockedLookup.mockResolvedValueOnce([
      { address: "8.8.8.8", family: 4 },
    ]);

    const result = await validatePublicUrl(
      "https://example.com"
    );

    expect(result.addresses).toHaveLength(1);
    expect(result.addresses[0].address).toBe("8.8.8.8");
  });

  it("rejects a domain resolving to a private IP", async () => {
    mockedLookup.mockResolvedValueOnce([
      { address: "192.168.1.1", family: 4 },
    ]);

    await expect(
      validatePublicUrl("https://example.com")
    ).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("rejects mixed public and private DNS results", async () => {
   mockedLookup.mockResolvedValueOnce([
      { address: "8.8.8.8", family: 4 },
      { address: "10.0.0.1", family: 4 },
    ]);

    await expect(
      validatePublicUrl("https://example.com")
    ).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});