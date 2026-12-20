import {
  beforeEach,
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  runWorkerSupervisor,
} from "../../../lib/monitoring/worker-supervisor";

import {
  acquireWorkerLock,
} from "../../../lib/monitoring/worker-lock";
import {
  releaseWorkerLockWithRetry,
} from "../../../lib/monitoring/release-worker-lock-with-retry";
import {
  startWorkerHeartbeat,
} from "../../../lib/monitoring/worker-heartbeat";

import {
  runWorkerCycle,
} from "../../../lib/monitoring/worker-cycle";

import {
  abortableDelay,
} from "../../../lib/monitoring/abortable-delay";

import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";

vi.mock(
  "../../../lib/monitoring/worker-lock"
);

vi.mock(
  "../../../lib/monitoring/worker-heartbeat"
);
vi.mock(
  "../../../lib/monitoring/release-worker-lock-with-retry"
);
vi.mock(
  "../../../lib/monitoring/worker-cycle"
);

vi.mock(
  "../../../lib/monitoring/abortable-delay"
);

const mockAcquire = vi.mocked(
  acquireWorkerLock
);

const mockRelease = vi.mocked(
  releaseWorkerLockWithRetry
);

const mockHeartbeat = vi.mocked(
  startWorkerHeartbeat
);

const mockCycle = vi.mocked(
  runWorkerCycle
);

const mockDelay = vi.mocked(
  abortableDelay
);

const mockStopHeartbeat =
  vi.fn<() => Promise<void>>();

const workerId = "supervisor-worker";

const lockToken = "550e8400-e29b-41d4-a716-446655440000";

const completedCycle = {
  status: "COMPLETED",
} as Awaited<
  ReturnType<typeof runWorkerCycle>
>;

const stoppedCycle = {
  status: "STOPPED",
  reason: "EXECUTION_STOPPED",
} as Awaited<
  ReturnType<typeof runWorkerCycle>
>;

function createAcquiredLock(
  id = workerId
) {
  return {
    acquired: true,
    workerId: id,
    lockToken,
    acquiredAt: new Date(),
    leaseExpiresAt: new Date(
      Date.now() + 60000
    ),
  } as const;
}

beforeEach(() => {
  vi.resetAllMocks();

  mockAcquire.mockResolvedValue(
    createAcquiredLock()
  );

  mockRelease.mockResolvedValue({
    released: true,
  });

  mockStopHeartbeat.mockResolvedValue(
    undefined
  );

  mockHeartbeat.mockReturnValue({
    stop: mockStopHeartbeat,
  });

  mockCycle.mockResolvedValue(
    stoppedCycle
  );

  mockDelay.mockResolvedValue(
    undefined
  );

  vi.spyOn(console, "error")
    .mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Worker supervisor", () => {

  // Test 1

  it("does not start without global ownership", async () => {
    mockAcquire.mockResolvedValue({
      acquired: false,
      reason: "LOCK_UNAVAILABLE",
    });

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("LOCK_UNAVAILABLE");

    expect(result.lockAcquired)
      .toBe(false);

    expect(mockHeartbeat)
      .not.toHaveBeenCalled();

    expect(mockCycle)
      .not.toHaveBeenCalled();

    expect(mockRelease)
      .not.toHaveBeenCalled();
  });

  // Test 2

  it("acquires ownership before starting monitoring", async () => {
    await runWorkerSupervisor({
      workerId,
    });

    expect(mockAcquire)
      .toHaveBeenCalledWith(workerId);

    expect(
      mockAcquire.mock.invocationCallOrder[0]
    ).toBeLessThan(
      mockHeartbeat.mock.invocationCallOrder[0]
    );

    expect(
      mockHeartbeat.mock.invocationCallOrder[0]
    ).toBeLessThan(
      mockCycle.mock.invocationCallOrder[0]
    );
  });

  // Test 3

  it("passes acquired ownership to the heartbeat", async () => {
    await runWorkerSupervisor({
      workerId,
    });

    expect(mockHeartbeat)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          workerId,
          lockToken,
          leaseExpiresAt: expect.any(Date),
          controller: expect.any(
            AbortController
          ),
        })
      );
  });

  // Test 4

  it("shares the heartbeat controller signal with monitoring cycles", async () => {
    await runWorkerSupervisor({
      workerId,
    });

    const heartbeatOptions =
      mockHeartbeat.mock.calls[0][0];

    expect(mockCycle)
      .toHaveBeenCalledWith({
        workerId,
        lockToken,
        signal:
          heartbeatOptions.controller.signal,
      });
  });

  // Test 5

  it("runs multiple successful cycles sequentially", async () => {
    mockCycle
      .mockResolvedValueOnce(
        completedCycle
      )
      .mockResolvedValueOnce(
        completedCycle
      )
      .mockResolvedValueOnce(
        stoppedCycle
      );

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.completedCycles)
      .toBe(2);

    expect(mockCycle)
      .toHaveBeenCalledTimes(3);

    expect(mockDelay)
      .toHaveBeenCalledTimes(2);

    expect(result.reason)
      .toBe("CYCLE_STOPPED");
  });

  // Test 6

  it("waits five seconds between successful cycles", async () => {
    mockCycle
      .mockResolvedValueOnce(
        completedCycle
      )
      .mockResolvedValueOnce(
        stoppedCycle
      );

    await runWorkerSupervisor({
      workerId,
    });

    expect(mockDelay)
      .toHaveBeenCalledWith(
        5000,
        expect.any(AbortSignal)
      );

    expect(
      mockCycle.mock.invocationCallOrder[0]
    ).toBeLessThan(
      mockDelay.mock.invocationCallOrder[0]
    );

    expect(
      mockDelay.mock.invocationCallOrder[0]
    ).toBeLessThan(
      mockCycle.mock.invocationCallOrder[1]
    );
  });

  // Test 7

  it("does not start for an already cancelled worker", async () => {
    const controller =
      new AbortController();

    controller.abort();

    const result =
      await runWorkerSupervisor({
        workerId,
        signal: controller.signal,
      });

    expect(result.reason)
      .toBe("SHUTDOWN_REQUESTED");

    expect(mockAcquire)
      .not.toHaveBeenCalled();

    expect(mockCycle)
      .not.toHaveBeenCalled();
  });

  // Test 8

  it("releases ownership when shutdown occurs during acquisition", async () => {
    const controller =
      new AbortController();

    mockAcquire.mockImplementation(
      async () => {
        controller.abort();

        return createAcquiredLock();
      }
    );

    const result =
      await runWorkerSupervisor({
        workerId,
        signal: controller.signal,
      });

    expect(result.lockAcquired)
      .toBe(true);

    expect(result.lockReleased)
      .toBe(true);

    expect(mockHeartbeat)
      .not.toHaveBeenCalled();

    expect(mockCycle)
      .not.toHaveBeenCalled();

    expect(mockRelease)
      .toHaveBeenCalledWith({
        workerId,
        lockToken,
      });
  });

  // Test 9

  it("stops when a monitoring cycle requests termination", async () => {
    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("CYCLE_STOPPED");

    expect(mockCycle)
      .toHaveBeenCalledTimes(1);

    expect(mockDelay)
      .not.toHaveBeenCalled();

    expect(result.lockReleased)
      .toBe(true);
  });

  // Test 10

  it("handles unexpected monitoring cycle errors", async () => {
    mockCycle.mockRejectedValue(
      new Error("Database unavailable")
    );

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("WORKER_FAILURE");

    expect(result.lockReleased)
      .toBe(true);

    expect(console.error)
      .toHaveBeenCalledWith(
        "[monitoring-worker-supervisor]",
        {
          workerId,
          errorName: "Error",
        }
      );
  });

  // Test 11

  it("stops when worker ownership is lost", async () => {
    mockCycle.mockRejectedValue(
      new MonitoringCancelledError()
    );

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("OWNERSHIP_LOST");

    expect(result.lockReleased)
      .toBe(true);
  });

  // Test 12

  it("handles external shutdown during monitoring", async () => {
    const controller =
      new AbortController();

    mockCycle.mockImplementation(
      async () => {
        controller.abort();

        throw new MonitoringCancelledError();
      }
    );

    const result =
      await runWorkerSupervisor({
        workerId,
        signal: controller.signal,
      });

    expect(result.reason)
      .toBe("SHUTDOWN_REQUESTED");

    expect(result.lockReleased)
      .toBe(true);

    expect(mockDelay)
      .not.toHaveBeenCalled();
  });

  // Test 13

  it("handles cancellation during the polling delay", async () => {
    const controller =
      new AbortController();

    mockCycle.mockResolvedValue(
      completedCycle
    );

    mockDelay.mockImplementation(
      async () => {
        controller.abort();

        throw new MonitoringCancelledError();
      }
    );

    const result =
      await runWorkerSupervisor({
        workerId,
        signal: controller.signal,
      });

    expect(result.reason)
      .toBe("SHUTDOWN_REQUESTED");

    expect(result.completedCycles)
      .toBe(1);

    expect(mockCycle)
      .toHaveBeenCalledTimes(1);

    expect(result.lockReleased)
      .toBe(true);
  });

  // Test 14

  it("stops when the heartbeat cancels the worker", async () => {
    mockHeartbeat.mockImplementation(
      (options) => {
        options.controller.abort();

        return {
          stop: mockStopHeartbeat,
        };
      }
    );

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("OWNERSHIP_LOST");

    expect(mockCycle)
      .not.toHaveBeenCalled();

    expect(result.lockReleased)
      .toBe(true);
  });

  // Test 15

  it("stops the heartbeat before releasing ownership", async () => {
    await runWorkerSupervisor({
      workerId,
    });

    expect(mockStopHeartbeat)
      .toHaveBeenCalledTimes(1);

    expect(
      mockStopHeartbeat.mock
        .invocationCallOrder[0]
    ).toBeLessThan(
      mockRelease.mock
        .invocationCallOrder[0]
    );
  });

  // Test 16

  it("waits for heartbeat cleanup before releasing ownership", async () => {
    let finishHeartbeat!: () => void;

    const pendingHeartbeat =
      new Promise<void>((resolve) => {
        finishHeartbeat = resolve;
      });

    mockStopHeartbeat.mockReturnValue(
      pendingHeartbeat
    );

    const pending =
      runWorkerSupervisor({
        workerId,
      });

    await vi.waitFor(() => {
      expect(mockStopHeartbeat)
        .toHaveBeenCalledTimes(1);
    });

    expect(mockRelease)
      .not.toHaveBeenCalled();

    finishHeartbeat();

    const result = await pending;

    expect(result.lockReleased)
      .toBe(true);
  });

  // Test 17

  it("does not release ownership while a cycle is still active", async () => {
    const controller =
      new AbortController();

    let finishCycle!: () => void;

    const pendingCycle =
      new Promise<void>((resolve) => {
        finishCycle = resolve;
      });

    mockCycle.mockImplementation(
      async () => {
        await pendingCycle;

        throw new MonitoringCancelledError();
      }
    );

    const pending =
      runWorkerSupervisor({
        workerId,
        signal: controller.signal,
      });

    await vi.waitFor(() => {
      expect(mockCycle)
        .toHaveBeenCalledTimes(1);
    });

    controller.abort();

    expect(mockRelease)
      .not.toHaveBeenCalled();

    finishCycle();

    const result = await pending;

    expect(result.lockReleased)
      .toBe(true);
  });

  // Test 18

  it("does not release ownership when heartbeat cleanup fails", async () => {
    mockStopHeartbeat.mockRejectedValue(
      new Error("Cleanup failed")
    );

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("CLEANUP_FAILED");

    expect(result.lockReleased)
      .toBe(false);

    expect(mockRelease)
      .not.toHaveBeenCalled();
  });

  // Test 19

  it("reports unsuccessful lock release", async () => {
    mockRelease.mockResolvedValue({
      released: false,
    });

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("CLEANUP_FAILED");

    expect(result.lockReleased)
      .toBe(false);
  });

  // Test 20

  it("handles database errors during lock release", async () => {
    mockRelease.mockRejectedValue(
      new Error("Database unavailable")
    );

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("CLEANUP_FAILED");

    expect(result.lockReleased)
      .toBe(false);
  });

  // Test 21

  it("handles database errors during lock acquisition", async () => {
    mockAcquire.mockRejectedValue(
      new Error("Database unavailable")
    );

    const result =
      await runWorkerSupervisor({
        workerId,
      });

    expect(result.reason)
      .toBe("WORKER_FAILURE");

    expect(result.lockAcquired)
      .toBe(false);

    expect(mockHeartbeat)
      .not.toHaveBeenCalled();

    expect(mockRelease)
      .not.toHaveBeenCalled();
  });

  // Test 22

  it("generates a worker ID when none is supplied", async () => {
    mockAcquire.mockImplementation(
      async (id) => createAcquiredLock(id)
    );

    const result =
      await runWorkerSupervisor();

    expect(result.workerId)
      .toMatch(/^worker-/);

    expect(mockAcquire)
      .toHaveBeenCalledWith(
        result.workerId
      );
  });

  // Test 23

  it("rejects an empty worker ID", async () => {
    await expect(
      runWorkerSupervisor({
        workerId: " ",
      })
    ).rejects.toThrow(
      "Worker ID is required"
    );

    expect(mockAcquire)
      .not.toHaveBeenCalled();
  });

  // Test 24

  it("removes the external cancellation listener after shutdown", async () => {
    const controller =
      new AbortController();

    const removeSpy = vi.spyOn(
      controller.signal,
      "removeEventListener"
    );

    await runWorkerSupervisor({
      workerId,
      signal: controller.signal,
    });

    expect(removeSpy)
      .toHaveBeenCalledWith(
        "abort",
        expect.any(Function)
      );
  });
});