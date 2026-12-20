import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import mongoose from "mongoose";

import { claimNextCheck } from "../../../lib/monitoring/claim";

import {
  prepareCheckExecution,
  startCheckExecution,
} from "../../../lib/monitoring/execution";

import {
  executeHttpCheck,
} from "../../../lib/monitoring/http-executor";

import {
  completeCheckExecution,
} from "../../../lib/monitoring/completion";

import {
  processNextCheck,
} from "../../../lib/monitoring/pipeline";

import {
  UnsafeUrlError,
} from "../../../lib/security/ssrf";

import type {
  CheckExecutionResult,
} from "../../../lib/monitoring/types";

import {
  finalizeReservation,
} from "../../../lib/monitoring/reservation";

import {
  verifyDispatchReservation,
} from "../../../lib/monitoring/dispatch";

import {
  assertWorkerOwnership,
  assertWorkerDispatchAllowed,
  type WorkerExecutionContext,
} from "../../../lib/monitoring/worker-context";

import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";
// ==========================================
// Mock dependencies
// ==========================================

vi.mock("../../../lib/monitoring/claim");

vi.mock("../../../lib/monitoring/execution");

vi.mock("../../../lib/monitoring/http-executor");

vi.mock("../../../lib/monitoring/completion");

vi.mock("../../../lib/monitoring/reservation");

vi.mock("../../../lib/monitoring/dispatch");

vi.mock(
  "../../../lib/monitoring/worker-context"
);

const mockFinalize = vi.mocked(
  finalizeReservation
);

const mockDispatch = vi.mocked(
  verifyDispatchReservation
);

const mockClaim = vi.mocked(claimNextCheck);

const mockPrepare = vi.mocked(
  prepareCheckExecution
);

const mockStart = vi.mocked(
  startCheckExecution
);

const mockExecute = vi.mocked(
  executeHttpCheck
);

const mockComplete = vi.mocked(
  completeCheckExecution
);

const mockAssertOwnership = vi.mocked(
  assertWorkerOwnership
);

const mockAssertDispatch = vi.mocked(
  assertWorkerDispatchAllowed
);
// ==========================================
// Test fixtures
// ==========================================

const workerId = "test-worker";
let controller: AbortController;

let context: WorkerExecutionContext;
const checkId = new mongoose.Types.ObjectId();

const monitorId = new mongoose.Types.ObjectId();

const resultId = new mongoose.Types.ObjectId();

const claimToken = "test-claim-token";

const startedAt = new Date();

const completedAt = new Date(
  startedAt.getTime() + 150
);

const leaseExpiresAt = new Date(
  startedAt.getTime() + 30000
);

const reservation = {
  checkId,
  workerId,
  claimToken,
};

const request = {
  url: "https://example.com/health",
  method: "GET" as const,
  expectedStatuses: [200],
  headers: undefined,
  body: undefined,
};

const healthyResult: CheckExecutionResult = {
  outcome: "HTTP_RESPONSE",
  health: "HEALTHY",
  httpStatus: 200,
  responseTimeMs: 150,
  errorCode: null,
  startedAt,
  completedAt,
};

// ==========================================
// Default successful pipeline
// ==========================================

beforeEach(() => {
  vi.resetAllMocks();
  controller = new AbortController();

context = {
  workerId,
  lockToken: "test-worker-lock",
  signal: controller.signal,
};

mockAssertOwnership.mockResolvedValue(undefined);

mockAssertDispatch.mockResolvedValue(undefined);
mockFinalize.mockResolvedValue({
  finalized: true,
});

mockDispatch.mockResolvedValue({
  allowed: true,
  remainingLeaseMs: 25000,
});
  mockClaim.mockResolvedValue({
    _id: checkId,
    monitorId,
    scheduledAt: startedAt,
    configVersion: 1,
    state: "CLAIMED",
    claimedBy: workerId,
    claimToken,
    claimedAt: startedAt,
    leaseExpiresAt,
    startedAt: null,
    completedAt: null,
    expiresAt: null,
    createdAt: startedAt,
    updatedAt: startedAt,
    __v: 0,
  });

  mockPrepare.mockResolvedValue({
    ready: true,
    checkId,
    monitorId,
    scheduledAt: startedAt,
    configVersion: 1,
    workerId,
    claimToken,
    request,
  });

  mockStart.mockResolvedValue({
    started: true,
    checkId,
    monitorId,
    scheduledAt: startedAt,
    configVersion: 1,
    startedAt,
    leaseExpiresAt,
  });

  mockExecute.mockResolvedValue(
    healthyResult
  );

  mockComplete.mockResolvedValue({
    completed: true,
    checkId,
    monitorId,
    resultId,
    health: "HEALTHY",
    summaryUpdated: true,
  });
});

// ==========================================
// Pipeline tests
// ==========================================

describe("Monitoring execution pipeline", () => {

  // Test 1: No available checks

  it("returns IDLE when no check is available", async () => {
    mockClaim.mockResolvedValue(null);

    const result = await processNextCheck(context);

    expect(result).toEqual({
      status: "IDLE",
    });

    expect(mockPrepare).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
  });

  // Test 2: Invalid worker ID

 it("rejects an empty worker ID", async () => {
  await expect(
    processNextCheck({
      ...context,
      workerId: "   ",
    })
  ).rejects.toThrow("Worker ID is required");

  expect(mockClaim).not.toHaveBeenCalled();

  expect(mockAssertOwnership)
    .not.toHaveBeenCalled();
});

  // Test 3: Preparation rejected

  it("skips execution when preparation is rejected", async () => {
    mockPrepare.mockResolvedValue({
      ready: false,
      reason: "MONITOR_NOT_ACTIVE",
    });

    const result = await processNextCheck(context);

    expect(result).toEqual({
      status: "SKIPPED",
      checkId,
      reason: "MONITOR_NOT_ACTIVE",
    });

    expect(mockStart).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
  });

  // Test 4: Authorization rejected

  it("does not send an HTTP request when authorization fails", async () => {
    mockStart.mockResolvedValue({
      started: false,
      reason: "INVALID_CLAIM",
    });

    const result = await processNextCheck(context);

    expect(result).toEqual({
      status: "SKIPPED",
      checkId,
      reason: "INVALID_CLAIM",
    });

    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
  });

  // Test 5: Healthy response

  it("completes a healthy monitoring check", async () => {
    const result = await processNextCheck(context);

    expect(result).toEqual({
      status: "COMPLETED",
      checkId,
      monitorId,
      resultId,
      health: "HEALTHY",
      summaryUpdated: true,
    });

  expect(mockExecute).toHaveBeenCalledWith(
  request,
  context.signal
);

    expect(mockComplete).toHaveBeenCalledWith({
      ...reservation,
      result: healthyResult,
    });
  });

  // Test 6: Unhealthy HTTP response

  it("completes an unhealthy HTTP response", async () => {
    const unhealthyResult: CheckExecutionResult = {
      ...healthyResult,
      health: "UNHEALTHY",
      httpStatus: 500,
    };

    mockExecute.mockResolvedValue(
      unhealthyResult
    );

    mockComplete.mockResolvedValue({
      completed: true,
      checkId,
      monitorId,
      resultId,
      health: "UNHEALTHY",
      summaryUpdated: true,
    });

    const result = await processNextCheck(context);

    expect(result).toMatchObject({
      status: "COMPLETED",
      health: "UNHEALTHY",
    });

    expect(mockComplete).toHaveBeenCalledWith({
      ...reservation,
      result: unhealthyResult,
    });
  });

  // Test 7: Timeout

  it("persists timeout results", async () => {
    const timeoutResult: CheckExecutionResult = {
      outcome: "TIMEOUT",
      health: "UNHEALTHY",
      httpStatus: null,
      responseTimeMs: 10000,
      errorCode: "REQUEST_TIMEOUT",
      startedAt,
      completedAt: new Date(
        startedAt.getTime() + 10000
      ),
    };

    mockExecute.mockResolvedValue(
      timeoutResult
    );

    mockComplete.mockResolvedValue({
      completed: true,
      checkId,
      monitorId,
      resultId,
      health: "UNHEALTHY",
      summaryUpdated: true,
    });

    const result = await processNextCheck(context);

    expect(result).toMatchObject({
      status: "COMPLETED",
      health: "UNHEALTHY",
    });

    expect(mockComplete).toHaveBeenCalledWith({
      ...reservation,
      result: timeoutResult,
    });
  });

  // Test 8: Network failure

  it("persists network failure results", async () => {
    const networkResult: CheckExecutionResult = {
      outcome: "NETWORK_ERROR",
      health: "UNHEALTHY",
      httpStatus: null,
      responseTimeMs: 150,
      errorCode: "CONNECTION_REFUSED",
      startedAt,
      completedAt,
    };

    mockExecute.mockResolvedValue(
      networkResult
    );

    mockComplete.mockResolvedValue({
      completed: true,
      checkId,
      monitorId,
      resultId,
      health: "UNHEALTHY",
      summaryUpdated: true,
    });

    const result = await processNextCheck(context);

    expect(result).toMatchObject({
      status: "COMPLETED",
      health: "UNHEALTHY",
    });

    expect(mockComplete).toHaveBeenCalledWith({
      ...reservation,
      result: networkResult,
    });
  });

  // Test 9: Completion rejected

  it("returns INCOMPLETE when completion is rejected", async () => {
    mockComplete.mockResolvedValue({
      completed: false,
      reason: "INVALID_RESERVATION",
    });

    const result = await processNextCheck(context);

    expect(result).toEqual({
      status: "INCOMPLETE",
      checkId,
      reason: "INVALID_RESERVATION",
    });

    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  // Test 10: Unsafe destination

  it("blocks unsafe destinations without saving a health result", async () => {
    mockExecute.mockRejectedValue(
      new UnsafeUrlError("Unsafe destination")
    );

    const result = await processNextCheck(context);

    expect(result).toEqual({
      status: "BLOCKED",
      checkId,
      reason: "UNSAFE_DESTINATION",
    });

    expect(mockComplete).not.toHaveBeenCalled();
  });

  // Test 11: Unexpected preparation error

  it("handles unexpected preparation errors", async () => {
    const logSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      mockPrepare.mockRejectedValue(
        new Error("Preparation failed")
      );

      const result = await processNextCheck(context);

      expect(result).toEqual({
        status: "FAILED",
        checkId,
        phase: "PREPARATION",
        reason: "PROCESSING_ERROR",
      });

      expect(mockStart).not.toHaveBeenCalled();
      expect(mockExecute).not.toHaveBeenCalled();
      expect(mockComplete).not.toHaveBeenCalled();

    } finally {
      logSpy.mockRestore();
    }
  });

  // Test 12: Persistence failure

  it("does not repeat HTTP execution when persistence fails", async () => {
    const logSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      mockComplete.mockRejectedValue(
        new Error("Database write failed")
      );

      const result = await processNextCheck(context);

      expect(result).toEqual({
        status: "FAILED",
        checkId,
        phase: "COMPLETION",
        reason: "PROCESSING_ERROR",
      });

      expect(mockExecute).toHaveBeenCalledTimes(1);
      expect(mockComplete).toHaveBeenCalledTimes(1);

      expect(logSpy).toHaveBeenCalledWith(
        "[monitoring-pipeline]",
        {
          checkId: checkId.toString(),
          phase: "COMPLETION",
          errorName: "Error",
        }
      );

    } finally {
      logSpy.mockRestore();
    }
  });

  // Test 13: Execution order

it("calls monitoring services in the correct order", async () => {
  await processNextCheck(context);

  expect(mockAssertOwnership)
    .toHaveBeenCalledTimes(3);

  expect(mockAssertOwnership)
    .toHaveBeenNthCalledWith(1, context);

  expect(mockAssertOwnership)
    .toHaveBeenNthCalledWith(2, context);

  expect(mockAssertOwnership)
    .toHaveBeenNthCalledWith(3, context);

  expect(mockAssertDispatch)
    .toHaveBeenCalledExactlyOnceWith(context);

  expect(mockClaim)
    .toHaveBeenCalledWith(workerId);

  expect(mockPrepare)
    .toHaveBeenCalledWith(reservation);

  expect(mockStart)
    .toHaveBeenCalledWith(reservation);

  expect(mockDispatch)
    .toHaveBeenCalledWith(reservation);

  expect(mockExecute)
    .toHaveBeenCalledWith(
      request,
      context.signal
    );

  const order = [
    mockAssertOwnership.mock.invocationCallOrder[0],

    mockClaim.mock.invocationCallOrder[0],

    mockPrepare.mock.invocationCallOrder[0],

    mockAssertOwnership.mock.invocationCallOrder[1],

    mockStart.mock.invocationCallOrder[0],

    mockAssertDispatch.mock.invocationCallOrder[0],

    mockDispatch.mock.invocationCallOrder[0],

    mockExecute.mock.invocationCallOrder[0],

    mockAssertOwnership.mock.invocationCallOrder[2],

    mockComplete.mock.invocationCallOrder[0],
  ];

  expect(order).toEqual(
    [...order].sort((a, b) => a - b)
  );

  expect(new Set(order).size).toBe(10);
});
  // Test 14

it("finalizes rejected preparation as MISSED", async () => {
  mockPrepare.mockResolvedValue({
    ready: false,
    reason: "CONFIG_VERSION_MISMATCH",
  });

  const result = await processNextCheck(context);

  expect(result.status).toBe("SKIPPED");

  expect(mockFinalize).toHaveBeenCalledWith({
    ...reservation,
    expectedState: "CLAIMED",
    terminalState: "MISSED",
  });

  expect(mockStart).not.toHaveBeenCalled();
  expect(mockExecute).not.toHaveBeenCalled();
});
// Test 15

it("does not execute when the dispatch lease is insufficient", async () => {
  mockDispatch.mockResolvedValue({
    allowed: false,
    reason: "INSUFFICIENT_LEASE",
  });

  const result = await processNextCheck(context);

  expect(result).toEqual({
    status: "SKIPPED",
    checkId,
    reason: "INSUFFICIENT_LEASE",
  });

  expect(mockFinalize).toHaveBeenCalledWith({
    ...reservation,
    expectedState: "RUNNING",
    terminalState: "INTERRUPTED",
  });

  expect(mockExecute).not.toHaveBeenCalled();
  expect(mockComplete).not.toHaveBeenCalled();
});
// Test 16

it("finalizes unsafe execution without recording downtime", async () => {
  mockExecute.mockRejectedValue(
    new UnsafeUrlError("Unsafe destination")
  );

  const result = await processNextCheck(context);

  expect(result.status).toBe("BLOCKED");

  expect(mockFinalize).toHaveBeenCalledWith({
    ...reservation,
    expectedState: "RUNNING",
    terminalState: "INTERRUPTED",
  });

  expect(mockComplete).not.toHaveBeenCalled();
  expect(mockExecute).toHaveBeenCalledTimes(1);
});
});

describe("Pipeline worker ownership", () => {

  // Test 1

 it("rejects an empty worker lock token", async () => {
  await expect(
    processNextCheck({
      ...context,
      lockToken: "   ",
    })
  ).rejects.toThrow(
    "Worker lock token is required"
  );

  expect(mockAssertOwnership)
    .not.toHaveBeenCalled();

  expect(mockClaim)
    .not.toHaveBeenCalled();
});

  // Test 2

  it("does not claim checks without global ownership", async () => {
    mockAssertOwnership.mockRejectedValue(
      new MonitoringCancelledError()
    );

    await expect(
      processNextCheck(context)
    ).rejects.toThrow(MonitoringCancelledError);

    expect(claimNextCheck)
      .not.toHaveBeenCalled();
  });

  // Test 3

  it("does not claim checks when ownership verification fails", async () => {
    mockAssertOwnership.mockRejectedValue(
      new Error("Database unavailable")
    );

    await expect(
      processNextCheck(context)
    ).rejects.toThrow("Database unavailable");

    expect(claimNextCheck)
      .not.toHaveBeenCalled();
  });

  // Test 4

  it("verifies ownership before claiming a check", async () => {
    vi.mocked(claimNextCheck)
      .mockResolvedValue(null);

    const result = await processNextCheck(context);

    expect(result.status).toBe("IDLE");

    expect(mockAssertOwnership)
      .toHaveBeenCalledWith(context);

    expect(
      mockAssertOwnership.mock.invocationCallOrder[0]
    ).toBeLessThan(
      vi.mocked(claimNextCheck)
        .mock.invocationCallOrder[0]
    );
  });
  // Test 5

it("finalizes a claimed check when cancellation occurs after claiming", async () => {
  const claimed = await claimNextCheck(workerId);

  expect(claimed).not.toBeNull();

  vi.mocked(claimNextCheck).mockClear();

  vi.mocked(claimNextCheck).mockImplementation(
    async () => {
      controller.abort();

      return claimed;
    }
  );

  await expect(
   processNextCheck(context)
  ).rejects.toThrow(MonitoringCancelledError);

  expect(finalizeReservation).toHaveBeenCalledWith(
    expect.objectContaining({
      workerId,
      expectedState: "CLAIMED",
      terminalState: "MISSED",
    })
  );

  expect(prepareCheckExecution)
    .not.toHaveBeenCalled();

  expect(executeHttpCheck)
    .not.toHaveBeenCalled();

  expect(completeCheckExecution)
    .not.toHaveBeenCalled();
});

// Test 6

it("prevents authorization when worker ownership is lost", async () => {
  mockAssertOwnership
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(
      new MonitoringCancelledError()
    );

  await expect(
  processNextCheck(context)
  ).rejects.toThrow(MonitoringCancelledError);

  expect(startCheckExecution)
    .not.toHaveBeenCalled();

  expect(finalizeReservation).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedState: "CLAIMED",
      terminalState: "MISSED",
    })
  );

  expect(executeHttpCheck)
    .not.toHaveBeenCalled();
});

// Test 7

it("interrupts execution when global dispatch ownership is rejected", async () => {
  mockAssertDispatch.mockRejectedValue(
    new MonitoringCancelledError()
  );

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(MonitoringCancelledError);

  expect(startCheckExecution)
    .toHaveBeenCalledTimes(1);

  expect(finalizeReservation).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedState: "RUNNING",
      terminalState: "INTERRUPTED",
    })
  );

  expect(executeHttpCheck)
    .not.toHaveBeenCalled();

  expect(completeCheckExecution)
    .not.toHaveBeenCalled();
});

// Test 8

it("does not dispatch when cancellation occurs during reservation verification", async () => {
  vi.mocked(
    verifyDispatchReservation
  ).mockImplementation(async () => {
    controller.abort();

    return {
      allowed: true,
      remainingLeaseMs: 20000,
    };
  });

  await expect(
   processNextCheck(context)
  ).rejects.toThrow(MonitoringCancelledError);

  expect(executeHttpCheck)
    .not.toHaveBeenCalled();

  expect(finalizeReservation).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedState: "RUNNING",
      terminalState: "INTERRUPTED",
    })
  );
});

// Test 9

it("passes the worker cancellation signal to the HTTP executor", async () => {
  const result = await processNextCheck(context);

  expect(result.status).toBe("COMPLETED");

  expect(executeHttpCheck).toHaveBeenCalledWith(
    expect.any(Object),
    controller.signal
  );

  expect(completeCheckExecution)
    .toHaveBeenCalledTimes(1);
});

// Test 10

it("interrupts a check cancelled during HTTP execution", async () => {
  vi.mocked(executeHttpCheck).mockImplementation(
    async () => {
      controller.abort();

      throw new MonitoringCancelledError();
    }
  );

  await expect(
   processNextCheck(context)
  ).rejects.toThrow(MonitoringCancelledError);

  expect(finalizeReservation).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedState: "RUNNING",
      terminalState: "INTERRUPTED",
    })
  );

  expect(completeCheckExecution)
    .not.toHaveBeenCalled();
});

// Test 11

it("does not persist results when ownership is lost before completion", async () => {
  mockAssertOwnership
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(
      new MonitoringCancelledError()
    );

  await expect(
   processNextCheck(context)
  ).rejects.toThrow(MonitoringCancelledError);

  expect(executeHttpCheck)
    .toHaveBeenCalledTimes(1);

  expect(completeCheckExecution)
    .not.toHaveBeenCalled();

  expect(finalizeReservation).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedState: "RUNNING",
      terminalState: "INTERRUPTED",
    })
  );
});

// Test 12

it("does not persist results after cancellation during completion ownership verification", async () => {
  mockAssertOwnership
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockImplementationOnce(async () => {
      controller.abort();
    });

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(MonitoringCancelledError);

  expect(completeCheckExecution)
    .not.toHaveBeenCalled();

  expect(finalizeReservation).toHaveBeenCalledWith(
    expect.objectContaining({
      terminalState: "INTERRUPTED",
    })
  );
});

// Test 13

it("propagates cancellation when reservation cleanup fails", async () => {
  const logSpy = vi
    .spyOn(console, "error")
    .mockImplementation(() => {});

  try {
    mockAssertDispatch.mockRejectedValue(
      new MonitoringCancelledError()
    );

    vi.mocked(
      finalizeReservation
    ).mockRejectedValue(
      new Error("Database unavailable")
    );

    await expect(
     processNextCheck(context)
    ).rejects.toThrow(MonitoringCancelledError);

    expect(logSpy).toHaveBeenCalledWith(
      "[monitoring-cleanup]",
      expect.objectContaining({
        errorName: "Error",
      })
    );

    expect(completeCheckExecution)
      .not.toHaveBeenCalled();
  } finally {
    logSpy.mockRestore();
  }
});

// Test 14

it("propagates cancellation when the reservation has already expired", async () => {
  mockAssertDispatch.mockRejectedValue(
    new MonitoringCancelledError()
  );

  vi.mocked(
    finalizeReservation
  ).mockResolvedValue({
    finalized: false,
  });

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(MonitoringCancelledError);

  expect(finalizeReservation)
    .toHaveBeenCalledTimes(1);

  expect(executeHttpCheck)
    .not.toHaveBeenCalled();

  expect(completeCheckExecution)
    .not.toHaveBeenCalled();
});
it("does not verify ownership or claim when already cancelled", async () => {
  controller.abort();

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  expect(mockAssertOwnership)
    .not.toHaveBeenCalled();

  expect(mockClaim)
    .not.toHaveBeenCalled();

  expect(mockExecute)
    .not.toHaveBeenCalled();
});
it("propagates cancellation when no check is available", async () => {
  mockClaim.mockImplementation(async () => {
    controller.abort();

    return null;
  });

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  expect(mockPrepare)
    .not.toHaveBeenCalled();

  expect(mockFinalize)
    .not.toHaveBeenCalled();

  expect(mockExecute)
    .not.toHaveBeenCalled();
});
it("finalizes a claimed reservation when cancelled during preparation", async () => {
  mockPrepare.mockImplementation(async () => {
    controller.abort();

    return {
      ready: true,
      checkId,
      monitorId,
      scheduledAt: startedAt,
      configVersion: 1,
      workerId,
      claimToken,
      request,
    };
  });

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  expect(mockFinalize).toHaveBeenCalledWith({
    ...reservation,
    expectedState: "CLAIMED",
    terminalState: "MISSED",
  });

  expect(mockStart)
    .not.toHaveBeenCalled();

  expect(mockExecute)
    .not.toHaveBeenCalled();

  expect(mockComplete)
    .not.toHaveBeenCalled();
});
it("interrupts a running reservation when cancelled during authorization", async () => {
  mockStart.mockImplementation(async () => {
    controller.abort();

    return {
      started: true,
      checkId,
      monitorId,
      scheduledAt: startedAt,
      configVersion: 1,
      startedAt,
      leaseExpiresAt,
    };
  });

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  expect(mockFinalize).toHaveBeenCalledWith({
    ...reservation,
    expectedState: "RUNNING",
    terminalState: "INTERRUPTED",
  });

  expect(mockAssertDispatch)
    .not.toHaveBeenCalled();

  expect(mockDispatch)
    .not.toHaveBeenCalled();

  expect(mockExecute)
    .not.toHaveBeenCalled();

  expect(mockComplete)
    .not.toHaveBeenCalled();
});
});