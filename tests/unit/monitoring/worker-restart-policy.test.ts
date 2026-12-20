import {
  describe,
  it,
  expect,
} from "vitest";

import {
  shouldRestartWorker,
  MAX_WORKER_RESTARTS,
} from "../../../lib/monitoring/worker-restart-policy";

function createContext() {
  return {
    reason: "WORKER_FAILURE",
    lockAcquired: true,
    lockReleased: true,
    failureCategory: "TRANSIENT" as const,
    restartCount: 0,
    signal: new AbortController().signal,
  };
}

describe("Worker restart policy", () => {
  it("allows restart after a safely cleaned up temporary failure", () => {
    expect(
      shouldRestartWorker(createContext())
    ).toBe(true);
  });

  it.each([
    "SHUTDOWN_REQUESTED",
    "LOCK_UNAVAILABLE",
    "OWNERSHIP_LOST",
    "CLEANUP_FAILED",
    "CYCLE_STOPPED",
  ])("does not restart after %s", (reason) => {
    expect(
      shouldRestartWorker({
        ...createContext(),
        reason,
      })
    ).toBe(false);
  });

  it("rejects restart when the lock was not acquired", () => {
    expect(
      shouldRestartWorker({
        ...createContext(),
        lockAcquired: false,
      })
    ).toBe(false);
  });

  it("rejects restart when the lock was not released", () => {
    expect(
      shouldRestartWorker({
        ...createContext(),
        lockReleased: false,
      })
    ).toBe(false);
  });

  it.each([
    "PERMANENT",
    "UNKNOWN",
    undefined,
  ] as const)(
    "rejects failure category %s",
    (failureCategory) => {
      expect(
        shouldRestartWorker({
          ...createContext(),
          failureCategory,
        })
      ).toBe(false);
    }
  );

  it("allows restart below the limit", () => {
    expect(
      shouldRestartWorker({
        ...createContext(),
        restartCount: MAX_WORKER_RESTARTS - 1,
      })
    ).toBe(true);
  });

  it("rejects restart at the maximum limit", () => {
    expect(
      shouldRestartWorker({
        ...createContext(),
        restartCount: MAX_WORKER_RESTARTS,
      })
    ).toBe(false);
  });

  it.each([
    -1,
    0.5,
    NaN,
    Infinity,
  ])("rejects invalid restart count %s", (restartCount) => {
    expect(
      shouldRestartWorker({
        ...createContext(),
        restartCount,
      })
    ).toBe(false);
  });

  it("does not restart after cancellation", () => {
    const controller = new AbortController();

    controller.abort();

    expect(
      shouldRestartWorker({
        ...createContext(),
        signal: controller.signal,
      })
    ).toBe(false);
  });
});