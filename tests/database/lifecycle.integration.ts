import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import mongoose from "mongoose";
import { IncidentModel } from "../../models/incident";
vi.mock("server-only", () => ({}));

vi.mock("@/lib/mongoose", () => ({
  connectDB: async () => {
    if (
      mongoose.connection.readyState !== 1 ||
      mongoose.connection.name !==
        "tracepoint_integration_test"
    ) {
      throw new Error(
        "Unsafe integration database connection"
      );
    }

    return mongoose;
  },
}));

import { MonitorModel } from "../../models/monitor";
import { UserModel } from "../../models/user";
import { ScheduledCheckModel } from "../../models/scheduled-check";
import { CheckResultModel } from "../../models/check-result";

import {
  changeMonitorStatus,
  deleteMonitor,
} from "../../lib/services/monitor.service";

import { claimNextCheck } from "../../lib/monitoring/claim";

import {
  startCheckExecution,
} from "../../lib/monitoring/execution";

import {
  CHECK_INTERVAL_MS,
} from "../../lib/monitoring/constants";

import {
  calculateExpiration,
} from "../../lib/monitoring/retention";

const TEST_DATABASE = "tracepoint_integration_test";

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

const models = [
  UserModel,
  MonitorModel,
  ScheduledCheckModel,
  CheckResultModel,
  IncidentModel,
];
  for (const model of models) {
    await model.createCollection();
    await model.createIndexes();
  }
});

async function cleanDatabase() {
  assertTestDatabase();

  await IncidentModel.deleteMany({});
  await CheckResultModel.deleteMany({});
  await ScheduledCheckModel.deleteMany({});
  await MonitorModel.deleteMany({});
  await UserModel.deleteMany({});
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

async function createTestMonitor(
  status: "ACTIVE" | "PAUSED" = "ACTIVE"
) {
  const user = await UserModel.create({
    monitorCount: 1,
  });

  const monitor = await MonitorModel.create({
    ownerId: user._id,
    name: "Lifecycle Test API",
    url: "https://example.com/health",
    method: "GET",
    expectedStatuses: [200],
    status,
    configVersion: 1,

    nextCheckAt:
      status === "ACTIVE" ? new Date() : null,
  });

  return {
    user,
    monitor,
    ownerId: user._id.toString(),
    monitorId: monitor._id.toString(),
  };
}

async function createPendingCheck(
  monitorId: mongoose.Types.ObjectId
) {
  return ScheduledCheckModel.create({
    monitorId,
    scheduledAt: new Date(),
    configVersion: 1,
    state: "PENDING",
  });
}

async function createRunningCheck(
  monitorId: mongoose.Types.ObjectId
) {
  await createPendingCheck(monitorId);

  const claimed = await claimNextCheck(
    "lifecycle-worker"
  );

  if (!claimed || !claimed.claimToken) {
    throw new Error("Failed to claim check");
  }

  const started = await startCheckExecution({
    checkId: claimed._id,
    workerId: "lifecycle-worker",
    claimToken: claimed.claimToken,
  });

  if (!started.started) {
    throw new Error("Failed to start check");
  }

  return claimed;
}

async function createHistoricalResult(
  monitorId: mongoose.Types.ObjectId
) {
  const startedAt = new Date(
    Date.now() - CHECK_INTERVAL_MS
  );

  const completedAt = new Date(
    startedAt.getTime() + 150
  );

  return CheckResultModel.create({
    monitorId,
    scheduledAt: startedAt,
    configVersion: 1,
    outcome: "HTTP_RESPONSE",
    health: "HEALTHY",
    httpStatus: 200,
    responseTimeMs: 150,
    errorCode: null,
    startedAt,
    completedAt,
    expiresAt: calculateExpiration(completedAt),
  });
}
async function createActiveIncident(
  monitorId: mongoose.Types.ObjectId
) {
  const firstFailureAt = new Date(
    Date.now() - CHECK_INTERVAL_MS * 2
  );

  const confirmedAt = new Date(
    Date.now() - CHECK_INTERVAL_MS
  );

  const incident = await IncidentModel.create({
    monitorId,
    status: "OPEN",

    firstFailureAt,
    confirmedAt,

    firstFailureResultId:
      new mongoose.Types.ObjectId(),

    triggerResultId:
      new mongoose.Types.ObjectId(),

    resolvedAt: null,
    closedAt: null,
    closureReason: null,
    recoveryResultId: null,
  });

  await MonitorModel.updateOne(
    { _id: monitorId },
    {
      $set: {
        activeIncidentId: incident._id,
        consecutiveFailures: 2,
        firstFailureAt,
        firstFailureResultId:
          incident.firstFailureResultId,
        lastProcessedSlotAt: confirmedAt,
      },
    }
  );

  return incident;
}
// ==========================================
// Pause and resume tests
// ==========================================

describe("Monitor lifecycle", () => {

  // Test 1: Pause

  it("pauses an active monitor", async () => {
    const { ownerId, monitorId } =
      await createTestMonitor();

    const result = await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    expect(result.status).toBe("PAUSED");
    expect(result.nextCheckAt).toBeNull();

    const persisted =
      await MonitorModel.findById(monitorId);

    expect(persisted?.status).toBe("PAUSED");
    expect(persisted?.nextCheckAt).toBeNull();
    expect(persisted?.consecutiveFailures).toBe(0);
  });

  // Test 2: Pending checks

  it("invalidates pending checks when paused", async () => {
    const { monitor, ownerId, monitorId } =
      await createTestMonitor();

    const check = await createPendingCheck(
      monitor._id
    );

    await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    const persisted =
      await ScheduledCheckModel.findById(check._id);

    expect(persisted?.state).toBe("MISSED");
    expect(persisted?.completedAt).not.toBeNull();
    expect(persisted?.expiresAt).not.toBeNull();

    expect(
      await claimNextCheck("another-worker")
    ).toBeNull();
  });

  // Test 3: Claimed checks

  it("invalidates existing reservations when paused", async () => {
    const { monitor, ownerId, monitorId } =
      await createTestMonitor();

    await createPendingCheck(monitor._id);

    const claimed = await claimNextCheck(
      "lifecycle-worker"
    );

    if (!claimed || !claimed.claimToken) {
      throw new Error("Claim failed");
    }

    await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    const started = await startCheckExecution({
      checkId: claimed._id,
      workerId: "lifecycle-worker",
      claimToken: claimed.claimToken,
    });

    expect(started.started).toBe(false);

    const persisted =
      await ScheduledCheckModel.findById(
        claimed._id
      );

    expect(persisted?.state).toBe("MISSED");
  });

  // Test 4: Running execution

  it("rejects pause during a running execution", async () => {
    const { monitor, ownerId, monitorId } =
      await createTestMonitor();

    const check = await createRunningCheck(
      monitor._id
    );

    await expect(
      changeMonitorStatus(
        ownerId,
        monitorId,
        "pause"
      )
    ).rejects.toMatchObject({
      code: "MONITOR_EXECUTION_IN_PROGRESS",
    });

    const persisted =
      await MonitorModel.findById(monitorId);

    expect(persisted?.status).toBe("ACTIVE");

    const running =
      await ScheduledCheckModel.findById(check._id);

    expect(running?.state).toBe("RUNNING");
  });

  // Test 5: Resume

  it("resumes with a fresh scheduling date", async () => {
    const { ownerId, monitorId } =
      await createTestMonitor("PAUSED");

    const before = Date.now();

    const result = await changeMonitorStatus(
      ownerId,
      monitorId,
      "resume"
    );

    const after = Date.now();

    expect(result.status).toBe("ACTIVE");
    expect(result.nextCheckAt).not.toBeNull();

    const nextTime = result.nextCheckAt!.getTime();

    expect(nextTime).toBeGreaterThanOrEqual(
      before + CHECK_INTERVAL_MS
    );

    expect(nextTime).toBeLessThanOrEqual(
      after + CHECK_INTERVAL_MS
    );
  });

  // Test 6: Repeated pause

  it("handles repeated pause requests safely", async () => {
    const { ownerId, monitorId } =
      await createTestMonitor();

    const first = await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    const second = await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    expect(first).toEqual(second);
    expect(second.status).toBe("PAUSED");
  });

  // Test 7: Ownership

  it("prevents another user from pausing a monitor", async () => {
    const { monitorId } =
      await createTestMonitor();

    const anotherUser =
      new mongoose.Types.ObjectId().toString();

    await expect(
      changeMonitorStatus(
        anotherUser,
        monitorId,
        "pause"
      )
    ).rejects.toMatchObject({
      code: "MONITOR_NOT_FOUND",
    });

    const persisted =
      await MonitorModel.findById(monitorId);

    expect(persisted?.status).toBe("ACTIVE");
  });
});

// ==========================================
// Deletion tests
// ==========================================

describe("Safe monitor deletion", () => {

  // Test 8: Cascading deletion

  it("deletes the monitor and its related records", async () => {
    const {
      user,
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    await createPendingCheck(monitor._id);
    await createHistoricalResult(monitor._id);

    const result = await deleteMonitor(
      ownerId,
      monitorId
    );

    expect(result.deleted).toBe(true);

    expect(
      await MonitorModel.findById(monitorId)
    ).toBeNull();

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(0);

    expect(
      await CheckResultModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(0);

    const updatedUser =
      await UserModel.findById(user._id);

    expect(updatedUser?.monitorCount).toBe(0);
  });

  // Test 9: Running execution

  it("rejects deletion during a running execution", async () => {
    const {
      user,
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    const check = await createRunningCheck(
      monitor._id
    );

    await expect(
      deleteMonitor(ownerId, monitorId)
    ).rejects.toMatchObject({
      code: "MONITOR_EXECUTION_IN_PROGRESS",
    });

    const persisted =
      await MonitorModel.findById(monitorId);

    expect(persisted?.status).toBe("ACTIVE");

    const running =
      await ScheduledCheckModel.findById(check._id);

    expect(running?.state).toBe("RUNNING");

    const updatedUser =
      await UserModel.findById(user._id);

    expect(updatedUser?.monitorCount).toBe(1);
  });

  // Test 10: Ownership

  it("prevents unauthorized deletion", async () => {
    const { monitorId } =
      await createTestMonitor();

    const anotherUser =
      new mongoose.Types.ObjectId().toString();

    await expect(
      deleteMonitor(anotherUser, monitorId)
    ).rejects.toMatchObject({
      code: "MONITOR_NOT_FOUND",
    });

    expect(
      await MonitorModel.findById(monitorId)
    ).not.toBeNull();
  });

  // Test 11: Concurrent deletion

  it("decrements the counter only once during concurrent deletion", async () => {
    const { user, ownerId, monitorId } =
      await createTestMonitor();

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        deleteMonitor(ownerId, monitorId)
      )
    );

    const successful = results.filter(
      (result) => result.status === "fulfilled"
    );

    expect(successful).toHaveLength(1);

    const updatedUser =
      await UserModel.findById(user._id);

    expect(updatedUser?.monitorCount).toBe(0);

    expect(
      await MonitorModel.findById(monitorId)
    ).toBeNull();
  });

  // Test 12: Transaction rollback

  it("rolls back deletion when the counter update fails", async () => {
    const {
      user,
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    const check = await createPendingCheck(
      monitor._id
    );

    const history = await createHistoricalResult(
      monitor._id
    );

    // Simulate an inconsistent user counter.

    await UserModel.updateOne(
      { _id: user._id },
      {
        $set: {
          monitorCount: 0,
        },
      }
    );

    await expect(
      deleteMonitor(ownerId, monitorId)
    ).rejects.toMatchObject({
      code: "MONITOR_COUNT_UPDATE_FAILED",
    });

    const persisted =
      await MonitorModel.findById(monitorId);

    expect(persisted?.status).toBe("ACTIVE");

    expect(
      await ScheduledCheckModel.findById(check._id)
    ).not.toBeNull();

    expect(
      await CheckResultModel.findById(history._id)
    ).not.toBeNull();
  });
});

describe("Incident lifecycle", () => {
  // Test 13

  it("closes an active incident when monitoring is paused", async () => {
    const {
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    const incident =
      await createActiveIncident(monitor._id);

    const result = await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    expect(result.status).toBe("PAUSED");

    const persisted =
      await IncidentModel.findById(incident._id);

    expect(persisted?.status)
      .toBe("CLOSED_UNVERIFIED");

    expect(persisted?.closureReason)
      .toBe("MONITOR_PAUSED");

    expect(persisted?.closedAt)
      .not.toBeNull();

    expect(persisted?.resolvedAt)
      .toBeNull();

    const updatedMonitor =
      await MonitorModel.findById(monitorId);

    expect(updatedMonitor?.activeIncidentId)
      .toBeNull();

    expect(updatedMonitor?.consecutiveFailures)
      .toBe(0);

    expect(updatedMonitor?.firstFailureAt)
      .toBeNull();

    expect(updatedMonitor?.firstFailureResultId)
      .toBeNull();
  });

  // Test 14

  it("does not reopen a closed incident when monitoring resumes", async () => {
    const {
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    const incident =
      await createActiveIncident(monitor._id);

    await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    const result = await changeMonitorStatus(
      ownerId,
      monitorId,
      "resume"
    );

    expect(result.status).toBe("ACTIVE");

    expect(result.nextCheckAt)
      .not.toBeNull();

    const persisted =
      await IncidentModel.findById(incident._id);

    expect(persisted?.status)
      .toBe("CLOSED_UNVERIFIED");

    const updatedMonitor =
      await MonitorModel.findById(monitorId);

    expect(updatedMonitor?.activeIncidentId)
      .toBeNull();

    expect(updatedMonitor?.consecutiveFailures)
      .toBe(0);
  });

  // Test 15

  it("preserves incident closure during repeated pause requests", async () => {
    const {
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    const incident =
      await createActiveIncident(monitor._id);

    await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    const first =
      await IncidentModel.findById(incident._id);

    await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    const second =
      await IncidentModel.findById(incident._id);

    expect(second?.closedAt)
      .toEqual(first?.closedAt);

    expect(second?.status)
      .toBe("CLOSED_UNVERIFIED");

    expect(
      await IncidentModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(1);
  });

  // Test 16

  it("preserves the active incident when pause is rejected", async () => {
    const {
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    const incident =
      await createActiveIncident(monitor._id);

    await createRunningCheck(monitor._id);

    await expect(
      changeMonitorStatus(
        ownerId,
        monitorId,
        "pause"
      )
    ).rejects.toMatchObject({
      code: "MONITOR_EXECUTION_IN_PROGRESS",
    });

    const persisted =
      await IncidentModel.findById(incident._id);

    expect(persisted?.status).toBe("OPEN");

    expect(persisted?.closedAt).toBeNull();

    const updatedMonitor =
      await MonitorModel.findById(monitorId);

    expect(updatedMonitor?.status)
      .toBe("ACTIVE");

    expect(updatedMonitor?.activeIncidentId?.toString())
      .toBe(incident._id.toString());

    expect(updatedMonitor?.consecutiveFailures)
      .toBe(2);
  });

  // Test 17

  it("deletes active and historical incidents with the monitor", async () => {
    const {
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    const historical =
      await createActiveIncident(monitor._id);

    await changeMonitorStatus(
      ownerId,
      monitorId,
      "pause"
    );

    await changeMonitorStatus(
      ownerId,
      monitorId,
      "resume"
    );

    const active =
      await createActiveIncident(monitor._id);

    expect(
      await IncidentModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(2);

    const result = await deleteMonitor(
      ownerId,
      monitorId
    );

    expect(result.deleted).toBe(true);

    expect(
      await IncidentModel.findById(historical._id)
    ).toBeNull();

    expect(
      await IncidentModel.findById(active._id)
    ).toBeNull();

    expect(
      await MonitorModel.findById(monitorId)
    ).toBeNull();
  });

  // Test 18

  it("preserves incident history when deletion rolls back", async () => {
    const {
      user,
      monitor,
      ownerId,
      monitorId,
    } = await createTestMonitor();

    const incident =
      await createActiveIncident(monitor._id);

    await UserModel.updateOne(
      { _id: user._id },
      {
        $set: {
          monitorCount: 0,
        },
      }
    );

    await expect(
      deleteMonitor(ownerId, monitorId)
    ).rejects.toMatchObject({
      code: "MONITOR_COUNT_UPDATE_FAILED",
    });

    const persisted =
      await IncidentModel.findById(incident._id);

    expect(persisted?.status).toBe("OPEN");

    const updatedMonitor =
      await MonitorModel.findById(monitorId);

    expect(updatedMonitor?.status)
      .toBe("ACTIVE");

    expect(updatedMonitor?.activeIncidentId?.toString())
      .toBe(incident._id.toString());
  });

  // Test 19

  it("prevents another user from closing an incident", async () => {
    const {
      monitor,
      monitorId,
    } = await createTestMonitor();

    const incident =
      await createActiveIncident(monitor._id);

    const anotherUser =
      new mongoose.Types.ObjectId().toString();

    await expect(
      changeMonitorStatus(
        anotherUser,
        monitorId,
        "pause"
      )
    ).rejects.toMatchObject({
      code: "MONITOR_NOT_FOUND",
    });

    const persisted =
      await IncidentModel.findById(incident._id);

    expect(persisted?.status).toBe("OPEN");

    expect(persisted?.closedAt).toBeNull();
  });

  // Test 20

  it("prevents multiple open incidents for one monitor", async () => {
    const { monitor } =
      await createTestMonitor();

    await createActiveIncident(monitor._id);

    await expect(
      createActiveIncident(monitor._id)
    ).rejects.toMatchObject({
      code: 11000,
    });

    expect(
      await IncidentModel.countDocuments({
        monitorId: monitor._id,
        status: "OPEN",
      })
    ).toBe(1);
  });
});