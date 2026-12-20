import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  waitWithAbort,
} from "../../../lib/monitoring/abortable";

describe("Abortable promise", () => {
  // Test 1

  it("returns the successful operation result", async () => {
    const controller = new AbortController();

    const result = await waitWithAbort(
      Promise.resolve("success"),
      controller.signal
    );

    expect(result).toBe("success");
  });

  // Test 2

  it("propagates operation failures", async () => {
    const controller = new AbortController();

    await expect(
      waitWithAbort(
        Promise.reject(new Error("DNS failure")),
        controller.signal
      )
    ).rejects.toThrow("DNS failure");
  });

  // Test 3

  it("rejects an already aborted signal", async () => {
    const controller = new AbortController();

    controller.abort(new Error("Cancelled"));

    await expect(
      waitWithAbort(
        Promise.resolve("success"),
        controller.signal
      )
    ).rejects.toThrow("Cancelled");
  });

  // Test 4

  it("stops waiting when cancellation occurs", async () => {
    const controller = new AbortController();

    const operation = new Promise<string>(
      () => {}
    );

    const result = waitWithAbort(
      operation,
      controller.signal
    );

    controller.abort(new Error("Cancelled"));

    await expect(result).rejects.toThrow(
      "Cancelled"
    );
  });

  // Test 5

  it("removes the abort listener after success", async () => {
    const controller = new AbortController();

    const removeSpy = vi.spyOn(
      controller.signal,
      "removeEventListener"
    );

    await waitWithAbort(
      Promise.resolve("success"),
      controller.signal
    );

    expect(removeSpy).toHaveBeenCalledWith(
      "abort",
      expect.any(Function)
    );

    removeSpy.mockRestore();
  });

  // Test 6

  it("removes the abort listener after failure", async () => {
    const controller = new AbortController();

    const removeSpy = vi.spyOn(
      controller.signal,
      "removeEventListener"
    );

    await expect(
      waitWithAbort(
        Promise.reject(new Error("Failed")),
        controller.signal
      )
    ).rejects.toThrow("Failed");

    expect(removeSpy).toHaveBeenCalledWith(
      "abort",
      expect.any(Function)
    );

    removeSpy.mockRestore();
  });

  // Test 7

  it("removes the abort listener after cancellation", async () => {
    const controller = new AbortController();

    const removeSpy = vi.spyOn(
      controller.signal,
      "removeEventListener"
    );

    const result = waitWithAbort(
      new Promise(() => {}),
      controller.signal
    );

    controller.abort(new Error("Cancelled"));

    await expect(result).rejects.toThrow(
      "Cancelled"
    );

    expect(removeSpy).toHaveBeenCalledWith(
      "abort",
      expect.any(Function)
    );

    removeSpy.mockRestore();
  });

  // Test 8

  it("handles an underlying rejection after cancellation", async () => {
    const controller = new AbortController();

    let rejectOperation!: (
      reason: Error
    ) => void;

    const operation = new Promise<string>(
      (_, reject) => {
        rejectOperation = reject;
      }
    );

    const result = waitWithAbort(
      operation,
      controller.signal
    );

    controller.abort(new Error("Cancelled"));

    await expect(result).rejects.toThrow(
      "Cancelled"
    );

    rejectOperation(
      new Error("Late DNS failure")
    );

    await Promise.resolve();
  });
});