import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  startWorkerHeartbeat,
} from "../../../lib/monitoring/worker-heartbeat";

import {
  renewWorkerLock,
} from "../../../lib/monitoring/worker-lock";

import {
  WORKER_HEARTBEAT_INTERVAL_MS,
  WORKER_LEASE_DURATION_MS,
} from "../../../lib/monitoring/constants";

vi.mock(
  "../../../lib/monitoring/worker-lock"
);

const mockRenew = vi.mocked(
  renewWorkerLock
);

const workerId = "heartbeat-worker";

const lockToken = "test-lock-token";

function createOptions() {
  return {
    workerId,
    lockToken,

    leaseExpiresAt: new Date(
      Date.now() + WORKER_LEASE_DURATION_MS
    ),

    controller: new AbortController(),
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  vi.useFakeTimers();

  vi.setSystemTime(
    new Date("2026-01-01T00:00:00Z")
  );

  mockRenew.mockResolvedValue({
    renewed: true,
  });

  vi.spyOn(console, "error")
    .mockImplementation(() => {});
});

afterEach(() => {
  vi.clearAllTimers();

  vi.useRealTimers();

  vi.restoreAllMocks();
});

describe("Worker heartbeat", () => {

  // Test 1

  it("does not renew before the heartbeat interval", async () => {
    const heartbeat = startWorkerHeartbeat(
      createOptions()
    );

    await vi.advanceTimersByTimeAsync(
      WORKER_HEARTBEAT_INTERVAL_MS - 1
    );

    expect(mockRenew)
      .not.toHaveBeenCalled();

    await heartbeat.stop();
  });

  // Test 2

  it("renews ownership at the heartbeat interval", async () => {
    const options = createOptions();

    const heartbeat =
      startWorkerHeartbeat(options);

    await vi.advanceTimersByTimeAsync(
      WORKER_HEARTBEAT_INTERVAL_MS
    );

    expect(mockRenew).toHaveBeenCalledWith(
      {
        workerId,
        lockToken,
      },
      new Date()
    );

    expect(options.controller.signal.aborted)
      .toBe(false);

    await heartbeat.stop();
  });

  // Test 3

  it("continues renewing while ownership remains valid", async () => {
    const options = createOptions();

    const heartbeat =
      startWorkerHeartbeat(options);

    await vi.advanceTimersByTimeAsync(
      WORKER_HEARTBEAT_INTERVAL_MS * 3
    );

    expect(mockRenew)
      .toHaveBeenCalledTimes(3);

    expect(options.controller.signal.aborted)
      .toBe(false);

    await heartbeat.stop();
  });

  // Test 4

  it("cancels the worker when ownership is lost", async () => {
    mockRenew.mockResolvedValue({
      renewed: false,
    });

    const options = createOptions();

    const heartbeat =
      startWorkerHeartbeat(options);

    await vi.advanceTimersByTimeAsync(
      WORKER_HEARTBEAT_INTERVAL_MS
    );

    expect(options.controller.signal.aborted)
      .toBe(true);

    expect(console.error)
      .toHaveBeenCalledWith(
        "[monitoring-worker-heartbeat]",
        {
          reason: "OWNERSHIP_LOST",
        }
      );

    expect(vi.getTimerCount()).toBe(0);

    await heartbeat.stop();
  });

  // Test 5

  it("cancels the worker when renewal fails", async () => {
    mockRenew.mockRejectedValue(
      new Error("Database unavailable")
    );

    const options = createOptions();

    const heartbeat =
      startWorkerHeartbeat(options);

    await vi.advanceTimersByTimeAsync(
      WORKER_HEARTBEAT_INTERVAL_MS
    );

    expect(options.controller.signal.aborted)
      .toBe(true);

    expect(console.error)
      .toHaveBeenCalledWith(
        "[monitoring-worker-heartbeat]",
        {
          reason: "RENEWAL_FAILED",
        }
      );

    await heartbeat.stop();
  });

  // Test 6

  it("does not start overlapping renewals", async () => {
    let finishRenewal!: (
      result: { renewed: boolean }
    ) => void;

    mockRenew.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRenewal = resolve;
        })
    );

    const heartbeat =
      startWorkerHeartbeat(createOptions());

    await vi.advanceTimersByTimeAsync(
      WORKER_HEARTBEAT_INTERVAL_MS * 3
    );

    expect(mockRenew)
      .toHaveBeenCalledTimes(1);

    finishRenewal({
      renewed: true,
    });

    await vi.advanceTimersByTimeAsync(0);

    await heartbeat.stop();
  });

  // Test 7

  it("cancels the worker when its lease expires during renewal", async () => {
    let finishRenewal!: (
      result: { renewed: boolean }
    ) => void;

    mockRenew.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRenewal = resolve;
        })
    );

    const options = createOptions();

    const heartbeat =
      startWorkerHeartbeat(options);

    await vi.advanceTimersByTimeAsync(
      WORKER_LEASE_DURATION_MS
    );

    expect(options.controller.signal.aborted)
      .toBe(true);

    expect(console.error)
      .toHaveBeenCalledWith(
        "[monitoring-worker-heartbeat]",
        {
          reason: "LEASE_EXPIRED",
        }
      );

    finishRenewal({
      renewed: true,
    });

    await heartbeat.stop();
  });

  // Test 8

  it("does not restart after a late successful renewal", async () => {
    let finishRenewal!: (
      result: { renewed: boolean }
    ) => void;

    mockRenew.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRenewal = resolve;
        })
    );

    const options = createOptions();

    const heartbeat =
      startWorkerHeartbeat(options);

    await vi.advanceTimersByTimeAsync(
      WORKER_LEASE_DURATION_MS
    );

    finishRenewal({
      renewed: true,
    });

    await vi.advanceTimersByTimeAsync(
      WORKER_HEARTBEAT_INTERVAL_MS * 2
    );

    expect(options.controller.signal.aborted)
      .toBe(true);

    expect(mockRenew)
      .toHaveBeenCalledTimes(1);

    expect(vi.getTimerCount()).toBe(0);

    await heartbeat.stop();
  });

  // Test 9

  it("stops renewing after external cancellation", async () => {
    const options = createOptions();

    const heartbeat =
      startWorkerHeartbeat(options);

    options.controller.abort();

    await vi.advanceTimersByTimeAsync(
      WORKER_LEASE_DURATION_MS
    );

    expect(mockRenew)
      .not.toHaveBeenCalled();

    expect(vi.getTimerCount()).toBe(0);

    await heartbeat.stop();
  });

  // Test 10

  it("does not start for an already aborted worker", async () => {
    const options = createOptions();

    options.controller.abort();

    const heartbeat =
      startWorkerHeartbeat(options);

    expect(vi.getTimerCount()).toBe(0);

    expect(mockRenew)
      .not.toHaveBeenCalled();

    await heartbeat.stop();
  });

  // Test 11

  it("cancels a worker with an expired initial lease", async () => {
    const options = createOptions();

    options.leaseExpiresAt = new Date(
      Date.now() - 1
    );

    const heartbeat =
      startWorkerHeartbeat(options);

    expect(options.controller.signal.aborted)
      .toBe(true);

    expect(mockRenew)
      .not.toHaveBeenCalled();

    expect(vi.getTimerCount()).toBe(0);

    await heartbeat.stop();
  });

  // Test 12

  it("extends the local lease after successful renewal", async () => {
    const options = createOptions();

    const heartbeat =
      startWorkerHeartbeat(options);

    await vi.advanceTimersByTimeAsync(
      WORKER_LEASE_DURATION_MS +
        WORKER_HEARTBEAT_INTERVAL_MS
    );

    expect(options.controller.signal.aborted)
      .toBe(false);

    expect(mockRenew.mock.calls.length)
      .toBeGreaterThan(1);

    await heartbeat.stop();
  });

  // Test 13

  it("clears timers during graceful shutdown", async () => {
    const heartbeat =
      startWorkerHeartbeat(createOptions());

    expect(vi.getTimerCount()).toBe(2);

    await heartbeat.stop();

    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(
      WORKER_LEASE_DURATION_MS
    );

    expect(mockRenew)
      .not.toHaveBeenCalled();
  });

  // Test 14

  it("waits for an active renewal during shutdown", async () => {
    let finishRenewal!: (
      result: { renewed: boolean }
    ) => void;

    mockRenew.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRenewal = resolve;
        })
    );

    const heartbeat =
      startWorkerHeartbeat(createOptions());

    await vi.advanceTimersByTimeAsync(
      WORKER_HEARTBEAT_INTERVAL_MS
    );

    let finished = false;

    const stopping = heartbeat.stop()
      .then(() => {
        finished = true;
      });

    await Promise.resolve();

    expect(finished).toBe(false);

    finishRenewal({
      renewed: true,
    });

    await stopping;

    expect(finished).toBe(true);

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 15

  it("supports repeated shutdown calls", async () => {
    const heartbeat =
      startWorkerHeartbeat(createOptions());

    await heartbeat.stop();

    await heartbeat.stop();

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 16

  it("rejects an empty worker ID", () => {
    expect(() =>
      startWorkerHeartbeat({
        ...createOptions(),
        workerId: "",
      })
    ).toThrow("Worker ID is required");
  });

  // Test 17

  it("rejects an empty lock token", () => {
    expect(() =>
      startWorkerHeartbeat({
        ...createOptions(),
        lockToken: "",
      })
    ).toThrow("Worker lock token is required");
  });

  // Test 18

  it("rejects an invalid lease expiration", () => {
    expect(() =>
      startWorkerHeartbeat({
        ...createOptions(),
        leaseExpiresAt: new Date("invalid"),
      })
    ).toThrow("Invalid lease expiration");
  });
});