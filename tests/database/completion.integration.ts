import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  IncidentModel,
} from "../../models/incident";
import mongoose from "mongoose";

import { MonitorModel } from "../../models/monitor";
import { ScheduledCheckModel } from "../../models/scheduled-check";
import { CheckResultModel } from "../../models/check-result";

import { claimNextCheck } from "../../lib/monitoring/claim";
import { startCheckExecution } from "../../lib/monitoring/execution";
import { completeCheckExecution } from "../../lib/monitoring/completion";
import { calculateExpiration } from "../../lib/monitoring/retention";

import {
  CHECK_LEASE_DURATION_MS,
} from "../../lib/monitoring/constants";

import type {
  CheckExecutionResult,
} from "../../lib/monitoring/types";

const TEST_DATABASE = "tracepoint_integration_test";

const now = new Date();

const completedAt = new Date(
  now.getTime() + 1000
);

const ownerId = new mongoose.Types.ObjectId();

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
// Database setup and cleanup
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

  await ScheduledCheckModel.createCollection();
  await ScheduledCheckModel.createIndexes();

  await CheckResultModel.createCollection();
  await CheckResultModel.createIndexes();
  await IncidentModel.createCollection();

await IncidentModel.createIndexes();
});

async function cleanDatabase() {
  assertTestDatabase();
await IncidentModel.deleteMany({});
  await CheckResultModel.deleteMany({});
  await ScheduledCheckModel.deleteMany({});
  await MonitorModel.deleteMany({});
}

beforeEach(async () => {
  await cleanDatabase();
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

async function createRunningCheck() {
  const monitor = await MonitorModel.create({
    ownerId,
    name: "Completion Test API",
    url: "https://example.com/health",
    method: "GET",
    expectedStatuses: [200],
    status: "ACTIVE",
    configVersion: 1,
    nextCheckAt: now,
  });

  await ScheduledCheckModel.create({
    monitorId: monitor._id,
    scheduledAt: now,
    configVersion: 1,
    state: "PENDING",
  });

  const claimed = await claimNextCheck(
    "worker-01",
    now
  );

  if (!claimed || !claimed.claimToken) {
    throw new Error("Failed to claim test check");
  }

  const input = {
    checkId: claimed._id,
    workerId: "worker-01",
    claimToken: claimed.claimToken,
  };

  const started = await startCheckExecution(
    input,
    now
  );

  if (!started.started) {
    throw new Error("Failed to start test check");
  }

  return {
    monitor,
    input,
  };
}

function createHealthyResult(): CheckExecutionResult {
  return {
    outcome: "HTTP_RESPONSE",
    health: "HEALTHY",
    httpStatus: 200,
    responseTimeMs: 1000,
    errorCode: null,
    startedAt: now,
    completedAt,
  };
}

function createUnhealthyResult(): CheckExecutionResult {
  return {
    outcome: "HTTP_RESPONSE",
    health: "UNHEALTHY",
    httpStatus: 500,
    responseTimeMs: 1000,
    errorCode: null,
    startedAt: now,
    completedAt,
  };
}

// ==========================================
// Completion integration tests
// ==========================================

describe("Completion database integration", () => {

  // Test 1: Healthy response

  it("persists a healthy result and updates the monitor", async () => {
    const { monitor, input } =
      await createRunningCheck();

    const result = await completeCheckExecution(
      {
        ...input,
        result: createHealthyResult(),
      },
      completedAt
    );

    expect(result.completed).toBe(true);

    if (!result.completed) {
      throw new Error("Completion failed");
    }

    expect(result.summaryUpdated).toBe(true);

    const savedResult = await CheckResultModel
      .findById(result.resultId)
      .lean();

    expect(savedResult?.health).toBe("HEALTHY");
    expect(savedResult?.httpStatus).toBe(200);
    expect(savedResult?.responseTimeMs).toBe(1000);

    expect(savedResult?.expiresAt).toEqual(
      calculateExpiration(completedAt)
    );

    const check = await ScheduledCheckModel
      .findById(input.checkId)
      .lean();

    expect(check?.state).toBe("COMPLETED");
    expect(check?.completedAt).toEqual(completedAt);

    expect(check?.expiresAt).toEqual(
      calculateExpiration(completedAt)
    );

    const updatedMonitor = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updatedMonitor?.lastHealth)
      .toBe("HEALTHY");

    expect(updatedMonitor?.lastHttpStatus)
      .toBe(200);

    expect(updatedMonitor?.lastResponseTimeMs)
      .toBe(1000);

    expect(updatedMonitor?.lastCheckedAt)
      .toEqual(completedAt);

    expect(updatedMonitor?.lastErrorType)
      .toBeNull();
  });

  // Test 2: Unhealthy HTTP response

  it("persists an unhealthy HTTP response", async () => {
    const { monitor, input } =
      await createRunningCheck();

    const result = await completeCheckExecution(
      {
        ...input,
        result: createUnhealthyResult(),
      },
      completedAt
    );

    expect(result.completed).toBe(true);

    const saved = await CheckResultModel
      .findOne({ monitorId: monitor._id })
      .lean();

    expect(saved?.health).toBe("UNHEALTHY");
    expect(saved?.httpStatus).toBe(500);
    expect(saved?.outcome).toBe("HTTP_RESPONSE");

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastHealth).toBe("UNHEALTHY");
    expect(updated?.lastHttpStatus).toBe(500);
    expect(updated?.lastErrorType).toBeNull();
    expect(updated?.consecutiveFailures)
  .toBe(1);

expect(updated?.firstFailureAt)
  .toEqual(now);

expect(updated?.firstFailureResultId?.toString())
  .toBe(saved?._id.toString());

expect(updated?.activeIncidentId)
  .toBeNull();

expect(
  await IncidentModel.countDocuments({
    monitorId: monitor._id,
  })
).toBe(0);
  });

  // Test 3: Timeout

  it("persists a timeout result", async () => {
    const { monitor, input } =
      await createRunningCheck();

    const timeoutCompletedAt = new Date(
      now.getTime() + 10000
    );

    const executionResult: CheckExecutionResult = {
      outcome: "TIMEOUT",
      health: "UNHEALTHY",
      httpStatus: null,
      responseTimeMs: 10000,
      errorCode: "REQUEST_TIMEOUT",
      startedAt: now,
      completedAt: timeoutCompletedAt,
    };

    const result = await completeCheckExecution(
      {
        ...input,
        result: executionResult,
      },
      timeoutCompletedAt
    );

    expect(result.completed).toBe(true);

    const saved = await CheckResultModel
      .findOne({ monitorId: monitor._id })
      .lean();

    expect(saved?.outcome).toBe("TIMEOUT");
    expect(saved?.httpStatus).toBeNull();
    expect(saved?.errorCode).toBe("REQUEST_TIMEOUT");

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastHealth).toBe("UNHEALTHY");
    expect(updated?.lastErrorType).toBe("TIMEOUT");
    expect(updated?.lastHttpStatus).toBeNull();
  });

  // Test 4: Network failure

  it("persists a network error", async () => {
    const { monitor, input } =
      await createRunningCheck();

    const executionResult: CheckExecutionResult = {
      outcome: "NETWORK_ERROR",
      health: "UNHEALTHY",
      httpStatus: null,
      responseTimeMs: 1000,
      errorCode: "CONNECTION_REFUSED",
      startedAt: now,
      completedAt,
    };

    const result = await completeCheckExecution(
      {
        ...input,
        result: executionResult,
      },
      completedAt
    );

    expect(result.completed).toBe(true);

    const saved = await CheckResultModel
      .findOne({ monitorId: monitor._id })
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

  // Test 5: Incorrect claim token

  it("rejects an incorrect claim token", async () => {
    const { input } = await createRunningCheck();

    const result = await completeCheckExecution(
      {
        ...input,
        claimToken: "incorrect-token",
        result: createHealthyResult(),
      },
      completedAt
    );

    expect(result).toEqual({
      completed: false,
      reason: "INVALID_RESERVATION",
    });

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);
  });

  // Test 6: Incorrect worker

  it("rejects an incorrect worker ID", async () => {
    const { input } = await createRunningCheck();

    const result = await completeCheckExecution(
      {
        ...input,
        workerId: "incorrect-worker",
        result: createHealthyResult(),
      },
      completedAt
    );

    expect(result).toEqual({
      completed: false,
      reason: "INVALID_RESERVATION",
    });

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);
  });

  // Test 7: Expired lease

  it("rejects an expired running reservation", async () => {
    const { input } = await createRunningCheck();

    const expiredTime = new Date(
      now.getTime() + CHECK_LEASE_DURATION_MS
    );

    const result = await completeCheckExecution(
      {
        ...input,
        result: createHealthyResult(),
      },
      expiredTime
    );

    expect(result).toEqual({
      completed: false,
      reason: "INVALID_RESERVATION",
    });

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);
  });

  // Test 8: Duplicate completion

  it("prevents duplicate sequential completion", async () => {
    const { input } = await createRunningCheck();

    const completionInput = {
      ...input,
      result: createHealthyResult(),
    };

    const first = await completeCheckExecution(
      completionInput,
      completedAt
    );

    const second = await completeCheckExecution(
      completionInput,
      completedAt
    );

    expect(first.completed).toBe(true);
    expect(second.completed).toBe(false);

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(1);
  });

  // Test 9: Concurrent completion

  it("allows only one concurrent completion", async () => {
    const { input } = await createRunningCheck();

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        completeCheckExecution(
          {
            ...input,
            result: createHealthyResult(),
          },
          completedAt
        )
      )
    );

    const successful = results.filter(
      (result) => result.completed
    );

    expect(successful).toHaveLength(1);

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(1);

    const check = await ScheduledCheckModel
      .findById(input.checkId)
      .lean();

    expect(check?.state).toBe("COMPLETED");
  });

  // Test 10: Preserve newer summary

  it("does not overwrite a newer monitor summary", async () => {
    const { monitor, input } =
      await createRunningCheck();

    const newerTime = new Date(
      completedAt.getTime() + 5000
    );

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $set: {
          lastHealth: "HEALTHY",
          lastCheckedAt: newerTime,
          lastHttpStatus: 200,
          lastResponseTimeMs: 150,
          lastScheduledAt: newerTime,
        },
      }
    );

    const result = await completeCheckExecution(
      {
        ...input,
        result: createUnhealthyResult(),
      },
      newerTime
    );

    expect(result.completed).toBe(true);

    if (!result.completed) {
      throw new Error("Completion failed");
    }

    expect(result.summaryUpdated).toBe(false);

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastHealth).toBe("HEALTHY");
    expect(updated?.lastCheckedAt).toEqual(newerTime);
    expect(updated?.lastHttpStatus).toBe(200);
    expect(updated?.lastResponseTimeMs).toBe(150);

    const saved = await CheckResultModel
      .findOne({ monitorId: monitor._id })
      .lean();

    expect(saved?.health).toBe("UNHEALTHY");
  });

  // Test 11: Transaction rollback

  it("rolls back when result insertion fails", async () => {
    const { monitor, input } =
      await createRunningCheck();

    // Create a conflicting result.
    // The unique index must reject another result
    // for the same monitor and scheduled slot.

    await CheckResultModel.create({
      monitorId: monitor._id,
      scheduledAt: now,
      configVersion: 1,
      ...createHealthyResult(),
      expiresAt: calculateExpiration(completedAt),
    });

    const before = await MonitorModel
      .findById(monitor._id)
      .lean();

    await expect(
      completeCheckExecution(
        {
          ...input,
          result: createHealthyResult(),
        },
        completedAt
      )
    ).rejects.toMatchObject({
      code: 11000,
    });

    const check = await ScheduledCheckModel
      .findById(input.checkId)
      .lean();

    expect(check?.state).toBe("RUNNING");
    expect(check?.completedAt).toBeNull();

    const updated = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updated?.lastHealth).toBeNull();
    expect(updated?.lastCheckedAt).toBeNull();

    expect(updated?.updatedAt)
      .toEqual(before?.updatedAt);

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(1);
    expect(updated?.consecutiveFailures)
  .toBe(0);

expect(updated?.activeIncidentId)
  .toBeNull();

expect(
  await IncidentModel.countDocuments()
).toBe(0);
  });

  // Test 12: Paused monitor

  it("rejects completion for a paused monitor", async () => {
    const { monitor, input } =
      await createRunningCheck();

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $set: {
          status: "PAUSED",
          nextCheckAt: null,
        },
      }
    );

    const result = await completeCheckExecution(
      {
        ...input,
        result: createHealthyResult(),
      },
      completedAt
    );

    expect(result).toEqual({
      completed: false,
      reason: "MONITOR_NOT_ELIGIBLE",
    });

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);
  });

  // Test 13: Changed configuration

  it("rejects completion for an outdated configuration", async () => {
    const { monitor, input } =
      await createRunningCheck();

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $inc: {
          configVersion: 1,
        },
      }
    );

    const result = await completeCheckExecution(
      {
        ...input,
        result: createHealthyResult(),
      },
      completedAt
    );

    expect(result).toEqual({
      completed: false,
      reason: "MONITOR_NOT_ELIGIBLE",
    });

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);
  });

  // Test 14: Invalid timestamps

  it("rejects invalid execution timestamps", async () => {
    const { input } = await createRunningCheck();

    const invalidResult: CheckExecutionResult = {
      ...createHealthyResult(),
      completedAt: new Date(
        now.getTime() - 1000
      ),
    };

    await expect(
      completeCheckExecution(
        {
          ...input,
          result: invalidResult,
        },
        completedAt
      )
    ).rejects.toThrow("Invalid execution timestamps");

    expect(
      await CheckResultModel.countDocuments()
    ).toBe(0);

    const check = await ScheduledCheckModel
      .findById(input.checkId)
      .lean();

    expect(check?.state).toBe("RUNNING");
  });
  
});