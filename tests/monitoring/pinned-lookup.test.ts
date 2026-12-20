import { describe, expect, it, vi } from "vitest";

import {
  createPinnedLookup,
} from "../../lib/monitoring/pinned-lookup";

describe("createPinnedLookup", () => {
  const destination = {
    url: new URL("https://example.com"),
    address: "8.8.8.8",
    family: 4 as const,
  };

  it("returns the pinned IP address", () => {
    const lookup = createPinnedLookup(destination);
    const callback = vi.fn();

    lookup(
      "example.com",
      { family: 4 },
      callback
    );

    expect(callback).toHaveBeenCalledWith(
      null,
      "8.8.8.8",
      4
    );
  });

  it("supports array-based lookup results", () => {
    const lookup = createPinnedLookup(destination);
    const callback = vi.fn();

    lookup(
      "example.com",
      { all: true },
      callback
    );

    expect(callback).toHaveBeenCalledWith(
      null,
      [
        {
          address: "8.8.8.8",
          family: 4,
        },
      ]
    );
  });

  it("rejects an unexpected hostname", () => {
    const lookup = createPinnedLookup(destination);
    const callback = vi.fn();

    lookup(
      "another.example.com",
      {},
      callback
    );

    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "EACCES",
      }),
      "",
      0
    );
  });

  it("rejects an incompatible address family", () => {
    const lookup = createPinnedLookup(destination);
    const callback = vi.fn();

    lookup(
      "example.com",
      { family: 6 },
      callback
    );

    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "EACCES",
      }),
      "",
      0
    );
  });
});