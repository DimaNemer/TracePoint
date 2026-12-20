import {
  describe,
  expect,
  it,
  vi,
  beforeEach,
} from "vitest";

import {
  validatePublicUrl,
  UnsafeUrlError,
} from "../../lib/security/ssrf";

import {
  resolveDestination,
} from "../../lib/monitoring/resolve-destination";

vi.mock("../../lib/security/ssrf", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../lib/security/ssrf")
    >();

  return {
    ...actual,
    validatePublicUrl: vi.fn(),
  };
});

const mockedValidate = vi.mocked(validatePublicUrl);

describe("resolveDestination", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns a validated IPv4 destination", async () => {
    mockedValidate.mockResolvedValue({
      url: "https://example.com/",
      addresses: [
        {
          address: "8.8.8.8",
          family: 4,
        },
      ],
    });

    const result = await resolveDestination(
      "https://example.com"
    );

    expect(result.address).toBe("8.8.8.8");
    expect(result.family).toBe(4);
    expect(result.url.hostname).toBe("example.com");
  });

  it("prefers IPv4 when both families are available", async () => {
    mockedValidate.mockResolvedValue({
      url: "https://example.com/",
      addresses: [
        {
          address: "2606:4700:4700::1111",
          family: 6,
        },
        {
          address: "1.1.1.1",
          family: 4,
        },
      ],
    });

    const result = await resolveDestination(
      "https://example.com"
    );

    expect(result.address).toBe("1.1.1.1");
    expect(result.family).toBe(4);
  });

  it("supports a public IPv6 destination", async () => {
    mockedValidate.mockResolvedValue({
      url: "https://example.com/",
      addresses: [
        {
          address: "2606:4700:4700::1111",
          family: 6,
        },
      ],
    });

    const result = await resolveDestination(
      "https://example.com"
    );

    expect(result.family).toBe(6);
  });

  it("rejects an empty address list", async () => {
    mockedValidate.mockResolvedValue({
      url: "https://example.com/",
      addresses: [],
    });

    await expect(
      resolveDestination("https://example.com")
    ).rejects.toThrow(UnsafeUrlError);
  });

  it("rejects private IP addresses", async () => {
    mockedValidate.mockResolvedValue({
      url: "https://example.com/",
      addresses: [
        {
          address: "192.168.1.1",
          family: 4,
        },
      ],
    });

    await expect(
      resolveDestination("https://example.com")
    ).rejects.toThrow(UnsafeUrlError);
  });

  it("rejects mixed public and private addresses", async () => {
    mockedValidate.mockResolvedValue({
      url: "https://example.com/",
      addresses: [
        {
          address: "8.8.8.8",
          family: 4,
        },
        {
          address: "127.0.0.1",
          family: 4,
        },
      ],
    });

    await expect(
      resolveDestination("https://example.com")
    ).rejects.toThrow(UnsafeUrlError);
  });

  it("propagates SSRF validation errors", async () => {
    mockedValidate.mockRejectedValue(
      new UnsafeUrlError("Unsafe destination")
    );

    await expect(
      resolveDestination("https://localhost")
    ).rejects.toThrow(UnsafeUrlError);
  });
});