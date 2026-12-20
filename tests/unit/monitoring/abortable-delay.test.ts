import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  abortableDelay,
} from "../../../lib/monitoring/abortable-delay";

import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.clearAllTimers();

  vi.useRealTimers();

  vi.restoreAllMocks();
});

describe("Abortable delay", () => {

  // Test 1

  it("resolves after the requested duration", async () => {
    let finished = false;

    const pending = abortableDelay(5000)
      .then(() => {
        finished = true;
      });

    await vi.advanceTimersByTimeAsync(4999);

    expect(finished).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    await pending;

    expect(finished).toBe(true);
  });

  // Test 2

  it("supports a zero duration", async () => {
    const pending = abortableDelay(0);

    await vi.advanceTimersByTimeAsync(0);

    await expect(pending)
      .resolves.toBeUndefined();
  });

  // Test 3

  it("supports an active cancellation signal", async () => {
    const controller =
      new AbortController();

    const pending = abortableDelay(
      5000,
      controller.signal
    );

    await vi.advanceTimersByTimeAsync(5000);

    await expect(pending)
      .resolves.toBeUndefined();

    expect(controller.signal.aborted)
      .toBe(false);
  });

  // Test 4

  it("rejects an already cancelled delay", async () => {
    const controller =
      new AbortController();

    controller.abort();

    await expect(
      abortableDelay(
        5000,
        controller.signal
      )
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 5

  it("cancels an ongoing delay", async () => {
    const controller =
      new AbortController();

    const pending = abortableDelay(
      5000,
      controller.signal
    );

    const assertion = expect(
      pending
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    await vi.advanceTimersByTimeAsync(2000);

    controller.abort();

    await assertion;

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 6

  it("removes the abort listener after completion", async () => {
    const controller =
      new AbortController();

    const removeSpy = vi.spyOn(
      controller.signal,
      "removeEventListener"
    );

    const pending = abortableDelay(
      5000,
      controller.signal
    );

    await vi.advanceTimersByTimeAsync(5000);

    await pending;

    expect(removeSpy)
      .toHaveBeenCalledWith(
        "abort",
        expect.any(Function)
      );

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 7

  it("removes the abort listener after cancellation", async () => {
    const controller =
      new AbortController();

    const removeSpy = vi.spyOn(
      controller.signal,
      "removeEventListener"
    );

    const pending = abortableDelay(
      5000,
      controller.signal
    );

    const assertion = expect(
      pending
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    controller.abort();

    await assertion;

    expect(removeSpy)
      .toHaveBeenCalledWith(
        "abort",
        expect.any(Function)
      );
  });

  // Test 8

  it("does not expose the external cancellation reason", async () => {
    const controller =
      new AbortController();

    const pending = abortableDelay(
      5000,
      controller.signal
    );

    const assertion = expect(
      pending
    ).rejects.toThrow(
      "Monitoring operation cancelled"
    );

    controller.abort(
      new Error("Sensitive internal information")
    );

    await assertion;
  });

  // Test 9

  it("rejects a negative duration", async () => {
    await expect(
      abortableDelay(-1)
    ).rejects.toThrow(
      "Invalid delay duration"
    );
  });

  // Test 10

  it("rejects a non-finite duration", async () => {
    await expect(
      abortableDelay(Infinity)
    ).rejects.toThrow(
      "Invalid delay duration"
    );
  });

  // Test 11

  it("rejects NaN duration", async () => {
    await expect(
      abortableDelay(NaN)
    ).rejects.toThrow(
      "Invalid delay duration"
    );
  });

  // Test 12

  it("rejects durations exceeding the timer limit", async () => {
    await expect(
      abortableDelay(2147483648)
    ).rejects.toThrow(
      "Invalid delay duration"
    );

    expect(vi.getTimerCount()).toBe(0);
  });
});