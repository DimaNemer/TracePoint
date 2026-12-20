import {
  afterAll,
   afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { IncidentModel } from "../../models/incident";
import mongoose from "mongoose";

import { MonitorModel } from "../../models/monitor";
import { ScheduledCheckModel } from "../../models/scheduled-check";
import { CheckResultModel } from "../../models/check-result";

import {
  runSchedulerCycle,
} from "../../lib/monitoring/scheduler";

import {
  processNextCheck,
} from "../../lib/monitoring/pipeline";

import {
  executeHttpCheck,
} from "../../lib/monitoring/http-executor";

import {
  recoverExpiredChecks,
} from "../../lib/monitoring/recovery";

import {
  CHECK_INTERVAL_MS,
} from "../../lib/monitoring/constants";

import {
  UnsafeUrlError,
} from "../../lib/security/ssrf";

import type {
  CheckExecutionResult,
} from "../../lib/monitoring/types";
import { WorkerLockModel } from "../../models/worker-lock";

import {
  acquireWorkerLock,
  releaseWorkerLock,
} from "../../lib/monitoring/worker-lock";

import type {
  WorkerExecutionContext,
} from "../../lib/monitoring/worker-context";

import {
  MonitoringCancelledError,
} from "../../lib/monitoring/cancellation";
// ==========================================
// Mock only the external HTTP executor
// ==========================================

vi.mock("../../lib/monitoring/http-executor");

const mockExecute = vi.mocked(executeHttpCheck);

const TEST_DATABASE = "tracepoint_integration_test";

const ownerId = new mongoose.Types.ObjectId();

const workerId = "pipeline-worker";
let context: WorkerExecutionContext;

let controller: AbortController;

let activeOwnership:
  | {
      workerId: string;
      lockToken: string;
    }
  | undefined;

// ==========================================
// Database safety
// ==========================================

function assertTestDatabase() {
  if (mongoose.connection.name !== TEST_DATABASE) {
    throw new Error(
      "Refusing to modify a non-test database"
    );
  }
}

// ==========================================
// Database setup
// ==========================================

beforeAll(async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error("MONGODB_URI is missing");
  }

  await mongoose.connect(uri, {
    dbName: TEST_DATABASE,
    serverSelectionTimeoutMS: 10000,
    autoIndex: false,
    autoCreate: false,
  });

  assertTestDatabase();

  await MonitorModel.createCollection();
  await MonitorModel.createIndexes();
await IncidentModel.createCollection();
await IncidentModel.createIndexes();
  await ScheduledCheckModel.createCollection();
  await ScheduledCheckModel.createIndexes();

  await CheckResultModel.createCollection();
  await CheckResultModel.createIndexes();

  await WorkerLockModel.createCollection();
await WorkerLockModel.createIndexes();
});

async function cleanDatabase() {
  assertTestDatabase();

  await IncidentModel.deleteMany({});
  await CheckResultModel.deleteMany({});
  await ScheduledCheckModel.deleteMany({});
  await MonitorModel.deleteMany({});
  await WorkerLockModel.deleteMany({});
}

beforeEach(async () => {
  activeOwnership = undefined;

  await cleanDatabase();

  vi.resetAllMocks();

  controller = new AbortController();

  const lock = await acquireWorkerLock(workerId);

  if (!lock.acquired) {
    throw new Error(
      "Failed to acquire integration test worker lock"
    );
  }

  activeOwnership = {
    workerId: lock.workerId,
    lockToken: lock.lockToken,
  };

  context = {
    ...activeOwnership,
    signal: controller.signal,
  };

  mockExecute.mockImplementation(async () => {
    return createHttpResult(200);
  });
});
afterEach(async () => {
  assertTestDatabase();

  controller?.abort();

  if (activeOwnership) {
    const result = await releaseWorkerLock(
      activeOwnership
    );

    expect(result.released).toBe(true);

    activeOwnership = undefined;
  }
});
afterAll(async () => {
  try {
    if (mongoose.connection.readyState === 1) {
      await cleanDatabase();
    }
  } finally {
    await mongoose.disconnect();
  }
});

// ==========================================
// Test fixtures
// ==========================================

async function createDueMonitor(
  name = "Pipeline Test API"
) {
  return MonitorModel.create({
    ownerId,
    name,
    url: "https://example.com/health",
    method: "GET",
    expectedStatuses: [200],
    status: "ACTIVE",
    configVersion: 1,
    nextCheckAt: new Date(),
  });
}

async function createScheduledMonitor(
  name = "Pipeline Test API"
) {
  const monitor = await createDueMonitor(name);

  await runSchedulerCycle();

  return monitor;
}

function createHttpResult(
  httpStatus: number
): CheckExecutionResult {
  const startedAt = new Date();

  return {
    outcome: "HTTP_RESPONSE",

    health:
      httpStatus === 200
        ? "HEALTHY"
        : "UNHEALTHY",

    httpStatus,
    responseTimeMs: 0,
    errorCode: null,
    startedAt,
    completedAt: new Date(),
  };
}

// ==========================================
// Pipeline integration tests
// ==========================================

describe("Monitoring pipeline integration", () => {

  // Test 1: Complete healthy monitoring flow

  it("schedules, executes and persists a healthy check", async () => {
    const monitor =
      await createScheduledMonitor();

  const result = await processNextCheck(
  context
);

    expect(result).toMatchObject({
      status: "COMPLETED",
      health: "HEALTHY",
      monitorId: monitor._id,
      summaryUpdated: true,
    });

    const check = await ScheduledCheckModel
      .findOne({
        monitorId: monitor._id,
      })
      .lean();

    expect(check?.state).toBe("COMPLETED");
    expect(check?.startedAt).not.toBeNull();
    expect(check?.completedAt).not.toBeNull();

    const saved = await CheckResultModel
      .findOne({
        monitorId: monitor._id,
      })
      .lean();

    expect(saved?.health).toBe("HEALTHY");
    expect(saved?.httpStatus).toBe(200);

    expect(saved?.scheduledAt).toEqual(
      check?.scheduledAt
    );

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastHealth).toBe("HEALTHY");
    expect(updated?.lastHttpStatus).toBe(200);

    expect(updated?.lastCheckedAt).toEqual(
      saved?.completedAt
    );

    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  // Test 2: HTTP server error

  it("persists an unhealthy HTTP response", async () => {
    const monitor =
      await createScheduledMonitor();

    mockExecute.mockImplementation(async () => {
      return createHttpResult(500);
    });

  const result = await processNextCheck(
  context
);

    expect(result).toMatchObject({
      status: "COMPLETED",
      health: "UNHEALTHY",
    });

    const saved = await CheckResultModel
      .findOne({
        monitorId: monitor._id,
      })
      .lean();

    expect(saved?.httpStatus).toBe(500);
    expect(saved?.health).toBe("UNHEALTHY");
    expect(saved?.outcome).toBe("HTTP_RESPONSE");

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastHealth).toBe("UNHEALTHY");
    expect(updated?.lastHttpStatus).toBe(500);
  });

  // Test 3: Timeout

  it("persists a timeout through the pipeline", async () => {
    const monitor =
      await createScheduledMonitor();

    mockExecute.mockImplementation(async () => {
      const startedAt = new Date();

      return {
        outcome: "TIMEOUT",
        health: "UNHEALTHY",
        httpStatus: null,
        responseTimeMs: 10000,
        errorCode: "REQUEST_TIMEOUT",
        startedAt,
        completedAt: new Date(),
      };
    });

  const result = await processNextCheck(
  context
);

    expect(result).toMatchObject({
      status: "COMPLETED",
      health: "UNHEALTHY",
    });

    const saved = await CheckResultModel
      .findOne({
        monitorId: monitor._id,
      })
      .lean();

    expect(saved?.outcome).toBe("TIMEOUT");
    expect(saved?.errorCode).toBe("REQUEST_TIMEOUT");
    expect(saved?.httpStatus).toBeNull();

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastErrorType).toBe("TIMEOUT");
    expect(updated?.lastHealth).toBe("UNHEALTHY");
  });

  // Test 4: Network failure

  it("persists a connection failure", async () => {
    const monitor =
      await createScheduledMonitor();

    mockExecute.mockImplementation(async () => {
      const startedAt = new Date();

      return {
        outcome: "NETWORK_ERROR",
        health: "UNHEALTHY",
        httpStatus: null,
        responseTimeMs: 0,
        errorCode: "CONNECTION_REFUSED",
        startedAt,
        completedAt: new Date(),
      };
    });

  const result = await processNextCheck(
  context
);

    expect(result).toMatchObject({
      status: "COMPLETED",
      health: "UNHEALTHY",
    });

    const saved = await CheckResultModel
      .findOne({
        monitorId: monitor._id,
      })
      .lean();

    expect(saved?.outcome).toBe("NETWORK_ERROR");

    expect(saved?.errorCode)
      .toBe("CONNECTION_REFUSED");

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastErrorType)
      .toBe("NETWORK_ERROR");
  });

  // Test 5: No available checks

  it("returns IDLE when no checks are available", async () => {
  const result = await processNextCheck(
  context
);

    expect(result).toEqual({
      status: "IDLE",
    });

    expect(mockExecute).not.toHaveBeenCalled();
  });

  // Test 6: Paused monitor

  it("does not execute a check for a paused monitor", async () => {
    const monitor =
      await createScheduledMonitor();

    // Simulate a lifecycle change after scheduling.

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $set: {
          status: "PAUSED",
          nextCheckAt: null,
        },
      }
    );

  const result = await processNextCheck(
  context
);

    expect(result).toMatchObject({
      status: "SKIPPED",
      reason: "MONITOR_NOT_ACTIVE",
    });

    expect(mockExecute).not.toHaveBeenCalled();

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);
  });

  // Test 7: Outdated configuration

  it("does not execute an outdated configuration", async () => {
    const monitor =
      await createScheduledMonitor();

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $inc: {
          configVersion: 1,
        },
      }
    );

  const result = await processNextCheck(
  context
);

    expect(result).toMatchObject({
      status: "SKIPPED",
      reason: "CONFIG_VERSION_MISMATCH",
    });

    expect(mockExecute).not.toHaveBeenCalled();

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);
  });

  // Test 8: Unsafe destination

  it("blocks an unsafe destination without recording downtime", async () => {
    const monitor =
      await createScheduledMonitor();

    mockExecute.mockRejectedValue(
      new UnsafeUrlError("Unsafe destination")
    );

  const result = await processNextCheck(
  context
);

    expect(result).toMatchObject({
      status: "BLOCKED",
      reason: "UNSAFE_DESTINATION",
    });

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastHealth).toBeNull();

    const check = await ScheduledCheckModel
      .findOne({
        monitorId: monitor._id,
      })
      .lean();
expect(check?.state).toBe("INTERRUPTED");
expect(check?.completedAt).not.toBeNull();
expect(check?.expiresAt).not.toBeNull();
  });

  // Test 9: Concurrent pipeline execution

 it("executes a scheduled check only once under concurrent processing", async () => {
  await createScheduledMonitor();

  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      processNextCheck(context)
    )
  );

  const completed = results.filter(
    (result) => result.status === "COMPLETED"
  );

  const idle = results.filter(
    (result) => result.status === "IDLE"
  );

  expect(completed).toHaveLength(1);
  expect(idle).toHaveLength(4);

  expect(mockExecute).toHaveBeenCalledTimes(1);

  expect(
    await CheckResultModel.countDocuments()
  ).toBe(1);
});
  // Test 10: Multiple monitors

  it("processes multiple monitors independently", async () => {
    const first = await createDueMonitor(
      "First API"
    );

    const second = await createDueMonitor(
      "Second API"
    );

    await runSchedulerCycle();

   const results = await Promise.all([
  processNextCheck(context),
  processNextCheck(context),
]);

    expect(
      results.every(
        (result) => result.status === "COMPLETED"
      )
    ).toBe(true);

    expect(mockExecute).toHaveBeenCalledTimes(2);

    expect(
      await CheckResultModel.countDocuments({
        monitorId: first._id,
      })
    ).toBe(1);

    expect(
      await CheckResultModel.countDocuments({
        monitorId: second._id,
      })
    ).toBe(1);
  });

  // Test 11: Repeated processing

  it("does not execute an already completed check again", async () => {
    await createScheduledMonitor();

   const first = await processNextCheck(context);

const second = await processNextCheck(context);

    expect(first.status).toBe("COMPLETED");
    expect(second.status).toBe("IDLE");

    expect(mockExecute).toHaveBeenCalledTimes(1);

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(1);
  });

  // Test 12: Recovery after unexpected failure

  it("recovers an interrupted execution without replaying it", async () => {
    const monitor =
      await createScheduledMonitor();

    const logSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      mockExecute.mockRejectedValue(
        new Error("Unexpected execution failure")
      );

    const result = await processNextCheck(context);

      expect(result).toMatchObject({
        status: "FAILED",
        phase: "EXECUTION",
      });

      const running = await ScheduledCheckModel
        .findOne({
          monitorId: monitor._id,
        })
        .lean();

      expect(running?.state).toBe("RUNNING");

      if (!running?.leaseExpiresAt) {
        throw new Error("Missing execution lease");
      }

      const recoveryTime = new Date(
        running.leaseExpiresAt.getTime() + 1
      );

      const recovery = await recoverExpiredChecks(
        recoveryTime
      );

      expect(recovery.interruptedRunning).toBe(1);

      const interrupted = await ScheduledCheckModel
        .findById(running._id)
        .lean();

      expect(interrupted?.state).toBe("INTERRUPTED");

    // Release the previous worker's ownership.

const released = await releaseWorkerLock({
  workerId: context.workerId,
  lockToken: context.lockToken,
});

expect(released.released).toBe(true);

activeOwnership = undefined;

controller.abort();

// Acquire ownership for the replacement worker.

const replacementLock = await acquireWorkerLock(
  "replacement-worker"
);

if (!replacementLock.acquired) {
  throw new Error(
    "Failed to acquire replacement worker lock"
  );
}

controller = new AbortController();

activeOwnership = {
  workerId: replacementLock.workerId,
  lockToken: replacementLock.lockToken,
};

context = {
  ...activeOwnership,
  signal: controller.signal,
};

const next = await processNextCheck(context);
      expect(next.status).toBe("IDLE");

      expect(mockExecute).toHaveBeenCalledTimes(1);

      expect(
        await CheckResultModel.countDocuments()
      ).toBe(0);

    } finally {
      logSpy.mockRestore();
    }
  });

  // Test 13: Future monitor scheduling

  it("does not execute a monitor before its scheduled time", async () => {
    await MonitorModel.create({
      ownerId,
      name: "Future API",
      url: "https://example.com/health",
      method: "GET",
      expectedStatuses: [200],
      status: "ACTIVE",
      configVersion: 1,

      nextCheckAt: new Date(
        Date.now() + CHECK_INTERVAL_MS
      ),
    });

    await runSchedulerCycle();

  const result = await processNextCheck(
  context
);

    expect(result.status).toBe("IDLE");

    expect(mockExecute).not.toHaveBeenCalled();

    expect(
      await ScheduledCheckModel.countDocuments()
    ).toBe(0);
  });
  it("does not claim a check with an invalid worker lock token", async () => {
  const monitor = await createScheduledMonitor();

  await expect(
    processNextCheck({
      ...context,
      lockToken: "invalid-lock-token",
    })
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  const check = await ScheduledCheckModel
    .findOne({
      monitorId: monitor._id,
    })
    .lean();

  expect(check?.state).toBe("PENDING");

  expect(mockExecute)
    .not.toHaveBeenCalled();

  expect(
    await CheckResultModel.countDocuments()
  ).toBe(0);
});
it("does not allow another worker to use the active worker lock", async () => {
  const monitor = await createScheduledMonitor();

  await expect(
    processNextCheck({
      ...context,
      workerId: "unauthorized-worker",
    })
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  const check = await ScheduledCheckModel
    .findOne({
      monitorId: monitor._id,
    })
    .lean();

  expect(check?.state).toBe("PENDING");

  expect(mockExecute)
    .not.toHaveBeenCalled();

  expect(
    await CheckResultModel.countDocuments()
  ).toBe(0);
});
it("does not claim checks when the worker lease has expired", async () => {
  const monitor = await createScheduledMonitor();

  await WorkerLockModel.updateOne(
    {
      ownerId: context.workerId,
    },
    {
      $set: {
        leaseExpiresAt: new Date(
          Date.now() - 1000
        ),
      },
    }
  );

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  const check = await ScheduledCheckModel
    .findOne({
      monitorId: monitor._id,
    })
    .lean();

  expect(check?.state).toBe("PENDING");

  expect(mockExecute)
    .not.toHaveBeenCalled();

  expect(
    await CheckResultModel.countDocuments()
  ).toBe(0);
});
it("interrupts a cancelled execution without persisting downtime", async () => {
  const monitor = await createScheduledMonitor();

  mockExecute.mockImplementation(
    async (_, signal) => {
      expect(signal).toBe(context.signal);

      controller.abort();

      throw new MonitoringCancelledError();
    }
  );

  await expect(
    processNextCheck(context)
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  const check = await ScheduledCheckModel
    .findOne({
      monitorId: monitor._id,
    })
    .lean();

  expect(check?.state).toBe("INTERRUPTED");

  expect(check?.completedAt).not.toBeNull();

  expect(check?.expiresAt).not.toBeNull();

  expect(mockExecute)
    .toHaveBeenCalledTimes(1);

  expect(
    await CheckResultModel.countDocuments()
  ).toBe(0);

  const updated = await MonitorModel
    .findById(monitor._id)
    .lean();

  expect(updated?.lastHealth).toBeNull();
});
});