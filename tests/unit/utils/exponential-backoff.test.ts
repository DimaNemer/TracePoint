import { describe, it, expect } from "vitest";

import {
  calculateBackoffDelay,
} from "../../../lib/utils/exponential-backoff";

describe("Exponential backoff", () => {
  it.each([
    [0, 500],
    [1, 1000],
    [2, 2000],
    [3, 4000],
    [4, 8000],
    [5, 15000],
    [6, 15000],
  ])(
    "calculates minimum delay for retry %s",
    (retryIndex, expected) => {
      expect(
        calculateBackoffDelay(retryIndex, {
          random: () => 0,
        })
      ).toBe(expected);
    }
  );

  it("calculates equal jitter correctly", () => {
    expect(
      calculateBackoffDelay(2, {
        random: () => 0.5,
      })
    ).toBe(3000);
  });

  it("respects the maximum delay", () => {
    expect(
      calculateBackoffDelay(100, {
        random: () => 0.999999,
      })
    ).toBe(30000);
  });

  it("handles extremely large retry indexes", () => {
    expect(
      calculateBackoffDelay(Number.MAX_SAFE_INTEGER, {
        random: () => 0,
      })
    ).toBe(15000);
  });

  it("supports custom configuration", () => {
    expect(
      calculateBackoffDelay(2, {
        baseDelayMs: 200,
        maxDelayMs: 1000,
        random: () => 0.5,
      })
    ).toBe(600);
  });

  it("supports a custom maximum delay", () => {
    expect(
      calculateBackoffDelay(10, {
        baseDelayMs: 200,
        maxDelayMs: 1000,
        random: () => 0,
      })
    ).toBe(500);
  });

  it("returns an integer delay", () => {
    expect(
      calculateBackoffDelay(0, {
        baseDelayMs: 3,
        random: () => 0,
      })
    ).toBe(2);
  });

  it("uses randomness within the expected range", () => {
    for (let i = 0; i < 100; i++) {
      const delay = calculateBackoffDelay(2);

      expect(delay).toBeGreaterThanOrEqual(2000);
      expect(delay).toBeLessThanOrEqual(4000);
    }
  });

  it.each([
    -1,
    0.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])("rejects invalid retry index %s", (retryIndex) => {
    expect(() =>
      calculateBackoffDelay(retryIndex)
    ).toThrow();
  });

  it.each([
    0,
    -100,
    1.5,
    NaN,
    Infinity,
  ])("rejects invalid base delay %s", (baseDelayMs) => {
    expect(() =>
      calculateBackoffDelay(0, { baseDelayMs })
    ).toThrow();
  });

  it.each([
    0,
    999,
    1000.5,
    NaN,
    Infinity,
    2147483648,
  ])("rejects invalid maximum delay %s", (maxDelayMs) => {
    expect(() =>
      calculateBackoffDelay(0, { maxDelayMs })
    ).toThrow();
  });

  it.each([
    -0.1,
    1,
    1.5,
    NaN,
    Infinity,
  ])("rejects invalid random value %s", (value) => {
    expect(() =>
      calculateBackoffDelay(0, {
        random: () => value,
      })
    ).toThrow();
  });
});