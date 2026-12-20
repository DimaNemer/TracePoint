import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  runWorkerCycle,
} from "../../../lib/monitoring/worker-cycle";

import {
  recoverExpiredChecks,
} from "../../../lib/monitoring/recovery";

import {
  runSchedulerCycle,
} from "../../../lib/monitoring/scheduler";

import {
  runExecutionPool,
} from "../../../lib/monitoring/execution-pool";

import {
  assertWorkerOwnership,
  type WorkerExecutionContext,
} from "../../../lib/monitoring/worker-context";
import {
  runIncidentCycle,
} from "../../../lib/monitoring/incident-cycle";
import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";

vi.mock(
  "../../../lib/monitoring/recovery"
);
vi.mock(
  "../../../lib/monitoring/incident-cycle"
);
vi.mock(
  "../../../lib/monitoring/scheduler"
);

vi.mock(
  "../../../lib/monitoring/execution-pool"
);

vi.mock(
  "../../../lib/monitoring/worker-context"
);

const mockRecovery = vi.mocked(
  recoverExpiredChecks
);

const mockScheduler = vi.mocked(
  runSchedulerCycle
);
const mockIncidentCycle = vi.mocked(
  runIncidentCycle
);
const mockExecution = vi.mocked(
  runExecutionPool
);

const mockOwnership = vi.mocked(
  assertWorkerOwnership
);

const executionResult = {
  attempted: 3,
  completed: 3,
  skipped: 0,
  blocked: 0,
  incomplete: 0,
  failed: 0,
  cancelled: 0,
  idle: 0,
  peakConcurrency: 3,
  stopped: false,
};

let controller: AbortController;

let context: WorkerExecutionContext;

// Only the scheduler's failedMonitors field
// is inspected by the monitoring cycle.

function createSchedulerResult(
  failedMonitors = 0
): Awaited<
  ReturnType<typeof runSchedulerCycle>
> {
  return {
    failedMonitors,
  } as Awaited<
    ReturnType<typeof runSchedulerCycle>
  >;
}

// Recovery output is passed through unchanged.

const recoveryResult = {} as Awaited<
  ReturnType<typeof recoverExpiredChecks>
>;

beforeEach(() => {
  vi.resetAllMocks();

  controller = new AbortController();

  context = {
    workerId: "cycle-worker",
    lockToken: "test-cycle-token",
    signal: controller.signal,
  };

  mockOwnership.mockResolvedValue(
    undefined
  );

  mockRecovery.mockResolvedValue(
    recoveryResult
  );

  mockScheduler.mockResolvedValue(
    createSchedulerResult()
  );

  mockExecution.mockResolvedValue({
    ...executionResult,
  });
  mockIncidentCycle.mockResolvedValue(
  undefined
);
});

describe("Monitoring worker cycle", () => {
// Test 1

it("completes a successful monitoring cycle", async () => {
  const result = await runWorkerCycle(context);

  expect(result.status)
    .toBe("COMPLETED");

  expect(result.recovery)
    .toEqual(recoveryResult);

  expect(result.scheduling)
    .toEqual(createSchedulerResult());

  expect(result.execution)
    .toEqual(executionResult);

  expect(mockIncidentCycle)
    .toHaveBeenCalledTimes(1);

  expect(mockIncidentCycle)
    .toHaveBeenCalledWith(context);
});
  // Test 2

it("executes all stages in the correct order", async () => {
  const operations: string[] = [];

  mockOwnership.mockImplementation(async () => {
    operations.push("OWNERSHIP");
  });

  mockRecovery.mockImplementation(async () => {
    operations.push("RECOVERY");

    return recoveryResult;
  });

  mockScheduler.mockImplementation(async () => {
    operations.push("SCHEDULING");

    return createSchedulerResult();
  });

  mockExecution.mockImplementation(async () => {
    operations.push("EXECUTION");

    return executionResult;
  });

  mockIncidentCycle.mockImplementation(async () => {
    operations.push("INCIDENTS");
  });

  await runWorkerCycle(context);

  expect(operations).toEqual([
    "OWNERSHIP",
    "RECOVERY",
    "OWNERSHIP",
    "SCHEDULING",
    "OWNERSHIP",
    "EXECUTION",
    "OWNERSHIP",
    "INCIDENTS",
  ]);
});
  // Test 3

  it("verifies ownership before every critical stage", async () => {
    await runWorkerCycle(context);

   expect(mockOwnership)
  .toHaveBeenCalledTimes(4);
expect(mockOwnership)
  .toHaveBeenNthCalledWith(
    4,
    context
  );
    expect(mockOwnership)
      .toHaveBeenNthCalledWith(
        1,
        context
      );

    expect(mockOwnership)
      .toHaveBeenNthCalledWith(
        2,
        context
      );

    expect(mockOwnership)
      .toHaveBeenNthCalledWith(
        3,
        context
      );
  });

  // Test 4

  it("passes the worker context to the execution pool", async () => {
    await runWorkerCycle(context);

    expect(mockExecution)
      .toHaveBeenCalledWith({
        context,
      });

    expect(mockExecution)
      .toHaveBeenCalledTimes(1);
  });

  // Test 5

  it("does not recover checks without worker ownership", async () => {
    mockOwnership.mockRejectedValue(
      new MonitoringCancelledError()
    );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(mockRecovery)
      .not.toHaveBeenCalled();

    expect(mockScheduler)
      .not.toHaveBeenCalled();

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 6

  it("does not schedule checks after ownership loss during recovery", async () => {
    mockOwnership
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(
        new MonitoringCancelledError()
      );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(mockRecovery)
      .toHaveBeenCalledTimes(1);

    expect(mockScheduler)
      .not.toHaveBeenCalled();

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 7

  it("does not execute checks after ownership loss during scheduling", async () => {
    mockOwnership
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(
        new MonitoringCancelledError()
      );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(mockRecovery)
      .toHaveBeenCalledTimes(1);

    expect(mockScheduler)
      .toHaveBeenCalledTimes(1);

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 8

  it("does not start operations for an already cancelled worker", async () => {
    controller.abort();

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(mockRecovery)
      .not.toHaveBeenCalled();

    expect(mockScheduler)
      .not.toHaveBeenCalled();

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 9

  it("stops when cancellation occurs during recovery", async () => {
    mockRecovery.mockImplementation(
      async () => {
        controller.abort();

        return recoveryResult;
      }
    );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(mockScheduler)
      .not.toHaveBeenCalled();

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 10

  it("stops when cancellation occurs during scheduling", async () => {
    mockScheduler.mockImplementation(
      async () => {
        controller.abort();

        return createSchedulerResult();
      }
    );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 11

  it("stops when the scheduler reports failed monitors", async () => {
    mockScheduler.mockResolvedValue(
      createSchedulerResult(1)
    );

    const result = await runWorkerCycle(
      context
    );

    expect(result).toMatchObject({
      status: "STOPPED",
      reason: "SCHEDULER_FAILURE",
      execution: null,
    });

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 12

  it("stops when the execution pool reports cancellation", async () => {
    mockExecution.mockResolvedValue({
      ...executionResult,
      completed: 0,
      cancelled: 3,
      stopped: true,
    });

    const result = await runWorkerCycle(
      context
    );

    expect(result).toMatchObject({
      status: "STOPPED",
      reason: "EXECUTION_STOPPED",
    });

    expect(result.execution?.cancelled)
      .toBe(3);
  });

  // Test 13

  it("stops when the execution pool reports processing failure", async () => {
    mockExecution.mockResolvedValue({
      ...executionResult,
      completed: 2,
      failed: 1,
      stopped: true,
    });

    const result = await runWorkerCycle(
      context
    );

    expect(result).toMatchObject({
      status: "STOPPED",
      reason: "EXECUTION_STOPPED",
    });

    expect(result.execution?.failed)
      .toBe(1);
  });

  // Test 14

  it("stops when the worker is cancelled during execution", async () => {
    mockExecution.mockImplementation(
      async () => {
        controller.abort();

        return executionResult;
      }
    );

    const result = await runWorkerCycle(
      context
    );

    expect(result).toMatchObject({
      status: "STOPPED",
      reason: "EXECUTION_STOPPED",
    });
  });

  // Test 15

  it("propagates unexpected recovery errors", async () => {
    mockRecovery.mockRejectedValue(
      new Error("Recovery failed")
    );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      "Recovery failed"
    );

    expect(mockScheduler)
      .not.toHaveBeenCalled();

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 16

  it("propagates unexpected scheduler errors", async () => {
    mockScheduler.mockRejectedValue(
      new Error("Scheduling failed")
    );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      "Scheduling failed"
    );

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 17

  it("propagates unexpected execution pool errors", async () => {
    mockExecution.mockRejectedValue(
      new Error("Execution failed")
    );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      "Execution failed"
    );
  });

  // Test 18

  it("completes normally when no eligible checks exist", async () => {
    mockExecution.mockResolvedValue({
      ...executionResult,
      attempted: 5,
      completed: 0,
      idle: 5,
      peakConcurrency: 5,
    });

    const result = await runWorkerCycle(
      context
    );

    expect(result.status)
      .toBe("COMPLETED");

    expect(result.execution?.idle)
      .toBe(5);

    expect(result.execution?.completed)
      .toBe(0);

    expect(result.execution?.stopped)
      .toBe(false);
  });

  // Test 19

  it("does not start execution when ownership verification fails unexpectedly", async () => {
    mockOwnership
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(
        new Error("Database unavailable")
      );

    await expect(
      runWorkerCycle(context)
    ).rejects.toThrow(
      "Database unavailable"
    );

    expect(mockExecution)
      .not.toHaveBeenCalled();
  });

  // Test 20

  it("runs recovery scheduling and execution only once per cycle", async () => {
    await runWorkerCycle(context);

    expect(mockRecovery)
      .toHaveBeenCalledTimes(1);

    expect(mockScheduler)
      .toHaveBeenCalledTimes(1);

    expect(mockExecution)
      .toHaveBeenCalledTimes(1);
  });
  // Test 21

it("processes deferred incidents after execution", async () => {
  const result =
    await runWorkerCycle(context);

  expect(result.status).toBe("COMPLETED");

  expect(mockIncidentCycle)
    .toHaveBeenCalledTimes(1);

  expect(mockIncidentCycle)
    .toHaveBeenCalledWith(context);
});

// Test 22

it("does not process incidents when execution stops", async () => {
  mockExecution.mockResolvedValue({
    ...executionResult,
    stopped: true,
  });

  await runWorkerCycle(context);

  expect(mockIncidentCycle)
    .not.toHaveBeenCalled();
});

// Test 23

it("does not process incidents after ownership loss", async () => {
  mockOwnership
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(
      new MonitoringCancelledError()
    );

  await expect(
    runWorkerCycle(context)
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  expect(mockIncidentCycle)
    .not.toHaveBeenCalled();
});

// Test 24

it("propagates unexpected incident processing errors", async () => {
  mockIncidentCycle.mockRejectedValue(
    new Error("Incident processing failed")
  );

  await expect(
    runWorkerCycle(context)
  ).rejects.toThrow(
    "Incident processing failed"
  );
});
});