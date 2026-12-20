import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import mongoose from "mongoose";

import {
  runExecutionPool,
} from "../../../lib/monitoring/execution-pool";

import {
  processNextCheck,
} from "../../../lib/monitoring/pipeline";

import {
  MAX_CONCURRENT_CHECKS,
  MAX_CHECKS_PER_CYCLE,
} from "../../../lib/monitoring/constants";

import {
  type WorkerExecutionContext,
} from "../../../lib/monitoring/worker-context";

import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";

vi.mock(
  "../../../lib/monitoring/pipeline"
);

const mockProcess = vi.mocked(
  processNextCheck
);

const workerId = "pool-worker";

const checkId =
  new mongoose.Types.ObjectId();

const monitorId =
  new mongoose.Types.ObjectId();

const resultId =
  new mongoose.Types.ObjectId();

const completedResult = {
  status: "COMPLETED",
  checkId,
  monitorId,
  resultId,
  health: "HEALTHY",
  summaryUpdated: true,
} as const;

// Reusable worker context fixture.

function createWorkerContext(
  id = workerId,
  signal = new AbortController().signal
): WorkerExecutionContext {
  return {
    workerId: id,
    lockToken: "test-worker-lock",
    signal,
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  mockProcess.mockResolvedValue(
    completedResult
  );
});

describe("Bounded execution pool", () => {

  // Test 1

  it("processes available checks", async () => {
    const result = await runExecutionPool({
      context: createWorkerContext(),
      maxChecks: 3,
    });

    expect(result.attempted).toBe(3);
    expect(result.completed).toBe(3);
    expect(result.failed).toBe(0);
    expect(result.cancelled).toBe(0);

    expect(mockProcess)
      .toHaveBeenCalledTimes(3);
  });

  // Test 2

  it("never exceeds five simultaneous operations", async () => {
    let active = 0;
    let peak = 0;

    mockProcess.mockImplementation(
      async () => {
        active++;

        peak = Math.max(peak, active);

        try {
          await new Promise<void>(
            (resolve) =>
              setTimeout(resolve, 10)
          );

          return completedResult;
        } finally {
          active--;
        }
      }
    );

    const result = await runExecutionPool({
      context: createWorkerContext(),
      maxChecks: 20,
    });

    expect(result.completed).toBe(20);

    expect(peak).toBe(
      MAX_CONCURRENT_CHECKS
    );

    expect(result.peakConcurrency).toBe(
      MAX_CONCURRENT_CHECKS
    );

    expect(active).toBe(0);
  });

  // Test 3

  it("supports a smaller concurrency limit", async () => {
    const result = await runExecutionPool({
      context: createWorkerContext(),
      concurrency: 2,
      maxChecks: 10,
    });

    expect(result.completed).toBe(10);
    expect(result.peakConcurrency).toBe(2);
  });

  // Test 4

  it("respects the maximum cycle budget", async () => {
    const result = await runExecutionPool({
      context: createWorkerContext(),
    });

    expect(result.attempted).toBe(
      MAX_CHECKS_PER_CYCLE
    );

    expect(mockProcess)
      .toHaveBeenCalledTimes(
        MAX_CHECKS_PER_CYCLE
      );
  });

  // Test 5

  it("does not create unnecessary slots", async () => {
    const result = await runExecutionPool({
      context: createWorkerContext(),
      concurrency: 5,
      maxChecks: 2,
    });

    expect(result.attempted).toBe(2);
    expect(result.peakConcurrency).toBe(2);
  });

  // Test 6

  it("stops when no eligible checks remain", async () => {
    mockProcess.mockResolvedValue({
      status: "IDLE",
    });

    const result = await runExecutionPool({
      context: createWorkerContext(),
      concurrency: 1,
    });

    expect(result.attempted).toBe(1);
    expect(result.idle).toBe(1);
    expect(result.completed).toBe(0);

    expect(mockProcess)
      .toHaveBeenCalledTimes(1);
  });

  // Test 7

  it("records skipped checks", async () => {
    mockProcess.mockResolvedValue({
      status: "SKIPPED",
      checkId,
      reason: "MONITOR_NOT_ACTIVE",
    });

    const result = await runExecutionPool({
      context: createWorkerContext(),
      maxChecks: 3,
    });

    expect(result.skipped).toBe(3);
    expect(result.completed).toBe(0);
  });

  // Test 8

  it("records blocked checks", async () => {
    mockProcess.mockResolvedValue({
      status: "BLOCKED",
      checkId,
      reason: "UNSAFE_DESTINATION",
    });

    const result = await runExecutionPool({
      context: createWorkerContext(),
      maxChecks: 2,
    });

    expect(result.blocked).toBe(2);
    expect(result.completed).toBe(0);
  });

  // Test 9

  it("records incomplete checks", async () => {
    mockProcess.mockResolvedValue({
      status: "INCOMPLETE",
      checkId,
      reason: "INVALID_RESERVATION",
    });

    const result = await runExecutionPool({
      context: createWorkerContext(),
      maxChecks: 2,
    });

    expect(result.incomplete).toBe(2);
  });

  // Test 10

  it("stops starting checks after a pipeline failure", async () => {
    mockProcess.mockResolvedValue({
      status: "FAILED",
      checkId,
      phase: "COMPLETION",
      reason: "PROCESSING_ERROR",
    });

    const result = await runExecutionPool({
      context: createWorkerContext(),
      concurrency: 1,
    });

    expect(result.failed).toBe(1);
    expect(result.stopped).toBe(true);

    expect(mockProcess)
      .toHaveBeenCalledTimes(1);
  });

  // Test 11

  it("handles unexpected pipeline exceptions", async () => {
    const logSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      mockProcess.mockRejectedValue(
        new Error("Database unavailable")
      );

      const result = await runExecutionPool({
        context: createWorkerContext(),
        concurrency: 1,
      });

      expect(result.failed).toBe(1);
      expect(result.cancelled).toBe(0);
      expect(result.stopped).toBe(true);

      expect(logSpy).toHaveBeenCalledWith(
        "[monitoring-execution-pool]",
        {
          errorName: "Error",
        }
      );
    } finally {
      logSpy.mockRestore();
    }
  });

  // Test 12

  it("does not start when already aborted", async () => {
    const controller =
      new AbortController();

    controller.abort();

    const result = await runExecutionPool({
      context: createWorkerContext(
        workerId,
        controller.signal
      ),
    });

    expect(result.attempted).toBe(0);
    expect(result.stopped).toBe(true);

    expect(mockProcess)
      .not.toHaveBeenCalled();
  });

  // Test 13

  it("stops starting new checks after cancellation", async () => {
    const controller =
      new AbortController();

    mockProcess.mockImplementation(
      async () => {
        controller.abort();

        return completedResult;
      }
    );

    const result = await runExecutionPool({
      context: createWorkerContext(
        workerId,
        controller.signal
      ),
      concurrency: 1,
    });

    expect(result.attempted).toBe(1);
    expect(result.completed).toBe(1);
    expect(result.stopped).toBe(true);
  });

  // Test 14

  it("waits for active operations before returning", async () => {
    const controller =
      new AbortController();

    let finished = 0;

    mockProcess.mockImplementation(
      async () => {
        await new Promise<void>(
          (resolve) =>
            setTimeout(resolve, 10)
        );

        controller.abort();

        finished++;

        return completedResult;
      }
    );

    const result = await runExecutionPool({
      context: createWorkerContext(
        workerId,
        controller.signal
      ),
      concurrency: 5,
    });

    expect(result.attempted).toBe(5);
    expect(result.completed).toBe(5);
    expect(result.stopped).toBe(true);
    expect(finished).toBe(5);
  });

  // Test 15

  it("rejects concurrency above the global limit", async () => {
    await expect(
      runExecutionPool({
        context: createWorkerContext(),
        concurrency: 6,
      })
    ).rejects.toThrow(
      "Invalid execution concurrency"
    );
  });

  // Test 16

  it("rejects zero concurrency", async () => {
    await expect(
      runExecutionPool({
        context: createWorkerContext(),
        concurrency: 0,
      })
    ).rejects.toThrow(
      "Invalid execution concurrency"
    );
  });

  // Test 17

  it("rejects an invalid cycle budget", async () => {
    await expect(
      runExecutionPool({
        context: createWorkerContext(),
        maxChecks: 51,
      })
    ).rejects.toThrow(
      "Invalid maximum checks"
    );
  });

  // Test 18

  it("rejects an empty worker ID", async () => {
    await expect(
      runExecutionPool({
        context: createWorkerContext(" "),
      })
    ).rejects.toThrow(
      "Worker ID is required"
    );
  });

  // ==========================================
  // Worker ownership and cancellation tests
  // ==========================================

  // Test 19

  it("rejects an empty worker lock token", async () => {
    await expect(
      runExecutionPool({
        context: {
          ...createWorkerContext(),
          lockToken: "",
        },
      })
    ).rejects.toThrow(
      "Worker lock token is required"
    );

    expect(mockProcess)
      .not.toHaveBeenCalled();
  });

  // Test 20

it("passes worker ownership context to the pipeline", async () => {
  mockProcess.mockResolvedValue({
    status: "IDLE",
  });

  const context = createWorkerContext();

  await runExecutionPool({
    context,
    concurrency: 1,
  });

  expect(mockProcess).toHaveBeenCalledTimes(1);

  expect(mockProcess).toHaveBeenCalledWith(
    expect.objectContaining({
      workerId: context.workerId,
      lockToken: context.lockToken,
      signal: expect.any(AbortSignal),
    })
  );
});
  // Test 21

  it("counts cancellation separately from processing failures", async () => {
    mockProcess.mockRejectedValue(
      new MonitoringCancelledError()
    );

    const result = await runExecutionPool({
      context: createWorkerContext(),
      concurrency: 1,
    });

    expect(result.cancelled).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.attempted).toBe(1);
    expect(result.stopped).toBe(true);
  });

  // Test 22

 it("shares one cancellation signal across execution slots", async () => {
  const signals: AbortSignal[] = [];

  mockProcess.mockImplementation(
    async (context) => {
      signals.push(context.signal);

      return {
        status: "IDLE",
      };
    }
  );

  await runExecutionPool({
    context: createWorkerContext(),
    concurrency: 5,
  });

  expect(signals).toHaveLength(5);

  expect(new Set(signals).size).toBe(1);
});
  // Test 23
it("cancels other active slots when one slot loses ownership", async () => {
  let calls = 0;

  mockProcess.mockImplementation(
    async (context) => {
      calls++;

      if (calls === 1) {
        throw new MonitoringCancelledError();
      }

      const signal = context.signal;

      return new Promise((_, reject) => {
        function cancel() {
          reject(
            new MonitoringCancelledError()
          );
        }

        if (signal.aborted) {
          cancel();
          return;
        }

        signal.addEventListener(
          "abort",
          cancel,
          { once: true }
        );
      });
    }
  );

  const result = await runExecutionPool({
    context: createWorkerContext(),
    concurrency: 5,
    maxChecks: 50,
  });

  expect(result.attempted).toBe(5);
  expect(result.cancelled).toBe(5);
  expect(result.failed).toBe(0);
  expect(result.completed).toBe(0);
  expect(result.stopped).toBe(true);

  expect(mockProcess)
    .toHaveBeenCalledTimes(5);
});
  // Test 24
it("propagates external worker cancellation to active slots", async () => {
  const controller =
    new AbortController();

  mockProcess.mockImplementation(
    async (context) => {
      const signal = context.signal;

      return new Promise((_, reject) => {
        function cancel() {
          reject(
            new MonitoringCancelledError()
          );
        }

        if (signal.aborted) {
          cancel();
          return;
        }

        signal.addEventListener(
          "abort",
          cancel,
          { once: true }
        );
      });
    }
  );

  const pending = runExecutionPool({
    context: createWorkerContext(
      workerId,
      controller.signal
    ),
    concurrency: 5,
  });

  controller.abort();

  const result = await pending;

  expect(result.attempted).toBe(5);
  expect(result.cancelled).toBe(5);
  expect(result.failed).toBe(0);
  expect(result.stopped).toBe(true);
});
  // Test 25

  it("does not abort the parent worker signal when the pool stops", async () => {
    const controller =
      new AbortController();

    mockProcess.mockRejectedValue(
      new MonitoringCancelledError()
    );

    const result = await runExecutionPool({
      context: createWorkerContext(
        workerId,
        controller.signal
      ),
      concurrency: 1,
    });

    expect(result.stopped).toBe(true);
    expect(result.cancelled).toBe(1);

    expect(controller.signal.aborted)
      .toBe(false);
  });

  // Test 26

  it("waits for active cleanup before returning after cancellation", async () => {
    const controller =
      new AbortController();

    let finishCleanup!: () => void;

    const cleanup = new Promise<void>(
      (resolve) => {
        finishCleanup = resolve;
      }
    );

    mockProcess.mockImplementation(
      async () => {
        await cleanup;

        throw new MonitoringCancelledError();
      }
    );

    let poolFinished = false;

    const pending = runExecutionPool({
      context: createWorkerContext(
        workerId,
        controller.signal
      ),
      concurrency: 5,
    }).then((result) => {
      poolFinished = true;

      return result;
    });

  controller.abort();

await new Promise<void>((resolve) => {
  setImmediate(resolve);
});

expect(poolFinished).toBe(false);

    finishCleanup();

    const result = await pending;

    expect(poolFinished).toBe(true);
    expect(result.attempted).toBe(5);
    expect(result.cancelled).toBe(5);
    expect(result.failed).toBe(0);
    expect(result.stopped).toBe(true);
  });
});