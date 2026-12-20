import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import mongoose from "mongoose";

import { MonitorModel } from "../../models/monitor";
import { IncidentModel } from "../../models/incident";
import { CheckResultModel } from "../../models/check-result";
import { ScheduledCheckModel } from "../../models/scheduled-check";

import {
  processMonitorIncidents,
} from "../../lib/monitoring/incident-processor";

import {
  calculateExpiration,
} from "../../lib/monitoring/retention";

import {
  CHECK_INTERVAL_MS,
} from "../../lib/monitoring/constants";

const TEST_DATABASE =
  "tracepoint_integration_test";

const ownerId =
  new mongoose.Types.ObjectId();

function assertTestDatabase() {
  if (
    mongoose.connection.name !== TEST_DATABASE
  ) {
    throw new Error(
      "Refusing to modify a non-test database"
    );
  }
}

async function cleanDatabase() {
  assertTestDatabase();

  await IncidentModel.deleteMany({});
  await CheckResultModel.deleteMany({});
  await ScheduledCheckModel.deleteMany({});
  await MonitorModel.deleteMany({});
}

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

beforeEach(async () => {
  await cleanDatabase();
});

afterAll(async () => {
  try {
    if (
      mongoose.connection.readyState === 1
    ) {
      await cleanDatabase();
    }
  } finally {
    await mongoose.disconnect();
  }
});

// ======================================
// Test helpers
// ======================================

async function createMonitor() {
  return MonitorModel.create({
    ownerId,
    name: "Incident Test API",
    url: "https://example.com/health",
    method: "GET",
    expectedStatuses: [200],
    status: "ACTIVE",
    configVersion: 1,
    nextCheckAt: new Date(),
  });
}

const BASE_SLOT_TIME =
  Date.now() - 20 * CHECK_INTERVAL_MS;

function createSlotTime(index: number) {
  return new Date(
    BASE_SLOT_TIME +
      index * CHECK_INTERVAL_MS
  );
}

async function createCompletedSlot(
  monitorId: mongoose.Types.ObjectId,
  scheduledAt: Date,
  health: "HEALTHY" | "UNHEALTHY"
) {
  const startedAt = scheduledAt;

  const completedAt = new Date(
    startedAt.getTime() + 100
  );

  const expiresAt =
    calculateExpiration(completedAt);

  await ScheduledCheckModel.create({
    monitorId,
    scheduledAt,
    configVersion: 1,
    state: "COMPLETED",
    startedAt,
    completedAt,
    expiresAt,
  });

  return CheckResultModel.create({
    monitorId,
    scheduledAt,
    configVersion: 1,
    outcome: "HTTP_RESPONSE",
    health,
    httpStatus:
      health === "HEALTHY" ? 200 : 500,
    responseTimeMs: 100,
    errorCode: null,
    startedAt,
    completedAt,
    expiresAt,
  });
}

async function processIncidents(
  monitorId: mongoose.Types.ObjectId
) {
  const session =
    await mongoose.startSession();

  try {
    return await session.withTransaction(
      async () => {
        return processMonitorIncidents(
          {
            monitorId,
            configVersion: 1,
          },
          session
        );
      }
    );
  } finally {
    await session.endSession();
  }
}

// ======================================
// Incident integration tests
// ======================================

describe("Incident processing integration", () => {
  // Test 1

  it("does not open an incident after one failure", async () => {
    const monitor = await createMonitor();

    const first = await createCompletedSlot(
      monitor._id,
      createSlotTime(1),
      "UNHEALTHY"
    );

    await processIncidents(monitor._id);

    const updated =
      await MonitorModel.findById(monitor._id);

    expect(updated?.consecutiveFailures)
      .toBe(1);

    expect(updated?.firstFailureAt)
      .toEqual(first.scheduledAt);

    expect(updated?.activeIncidentId)
      .toBeNull();

    expect(
      await IncidentModel.countDocuments()
    ).toBe(0);
  });

  // Test 2

  it("opens an incident after two consecutive failures", async () => {
    const monitor = await createMonitor();

    const first = await createCompletedSlot(
      monitor._id,
      createSlotTime(1),
      "UNHEALTHY"
    );

    const second = await createCompletedSlot(
      monitor._id,
      createSlotTime(2),
      "UNHEALTHY"
    );

    await processIncidents(monitor._id);

    const incident =
      await IncidentModel.findOne({
        monitorId: monitor._id,
      });

    expect(incident?.status).toBe("OPEN");

    expect(incident?.firstFailureAt)
      .toEqual(first.scheduledAt);

    expect(incident?.confirmedAt)
      .toEqual(second.scheduledAt);

    expect(
      incident?.triggerResultId.toString()
    ).toBe(second._id.toString());

    const updated =
      await MonitorModel.findById(monitor._id);

    expect(updated?.consecutiveFailures)
      .toBe(2);

    expect(
      updated?.activeIncidentId?.toString()
    ).toBe(incident?._id.toString());
  });

  // Test 3

  it("keeps the same incident during additional failures", async () => {
    const monitor = await createMonitor();

    for (let index = 1; index <= 4; index++) {
      await createCompletedSlot(
        monitor._id,
        createSlotTime(index),
        "UNHEALTHY"
      );
    }

    await processIncidents(monitor._id);

    expect(
      await IncidentModel.countDocuments({
        monitorId: monitor._id,
        status: "OPEN",
      })
    ).toBe(1);

    const updated =
      await MonitorModel.findById(monitor._id);

    expect(updated?.consecutiveFailures)
      .toBe(4);
  });

  // Test 4

  it("resolves an incident after a healthy check", async () => {
    const monitor = await createMonitor();

    await createCompletedSlot(
      monitor._id,
      createSlotTime(1),
      "UNHEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      createSlotTime(2),
      "UNHEALTHY"
    );

    await processIncidents(monitor._id);

    const recovery = await createCompletedSlot(
      monitor._id,
      createSlotTime(3),
      "HEALTHY"
    );

    await processIncidents(monitor._id);

    const incident =
      await IncidentModel.findOne({
        monitorId: monitor._id,
      });

    expect(incident?.status)
      .toBe("RESOLVED");

    expect(incident?.resolvedAt)
      .toEqual(recovery.scheduledAt);

    expect(
      incident?.recoveryResultId?.toString()
    ).toBe(recovery._id.toString());

    const updated =
      await MonitorModel.findById(monitor._id);

    expect(updated?.consecutiveFailures)
      .toBe(0);

    expect(updated?.activeIncidentId)
      .toBeNull();

    expect(updated?.firstFailureAt)
      .toBeNull();
  });

  // Test 5

  it("resets the failure sequence after a healthy check", async () => {
    const monitor = await createMonitor();

    await createCompletedSlot(
      monitor._id,
      createSlotTime(1),
      "UNHEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      createSlotTime(2),
      "HEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      createSlotTime(3),
      "UNHEALTHY"
    );

    await processIncidents(monitor._id);

    expect(
      await IncidentModel.countDocuments()
    ).toBe(0);

    const updated =
      await MonitorModel.findById(monitor._id);

    expect(updated?.consecutiveFailures)
      .toBe(1);
  });

  // Test 6

  it("creates a new incident after an earlier incident resolves", async () => {
    const monitor = await createMonitor();

    const sequence = [
      "UNHEALTHY",
      "UNHEALTHY",
      "HEALTHY",
      "UNHEALTHY",
      "UNHEALTHY",
    ] as const;

    for (
      let index = 0;
      index < sequence.length;
      index++
    ) {
      await createCompletedSlot(
        monitor._id,
        createSlotTime(index + 1),
        sequence[index]
      );
    }

    await processIncidents(monitor._id);

    expect(
      await IncidentModel.countDocuments({
        status: "RESOLVED",
      })
    ).toBe(1);

    expect(
      await IncidentModel.countDocuments({
        status: "OPEN",
      })
    ).toBe(1);
  });

  // Test 7

  it("does not process the same results twice", async () => {
    const monitor = await createMonitor();

    await createCompletedSlot(
      monitor._id,
      createSlotTime(1),
      "UNHEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      createSlotTime(2),
      "UNHEALTHY"
    );

    expect(
      await processIncidents(monitor._id)
    ).toBe(2);

    expect(
      await processIncidents(monitor._id)
    ).toBe(0);

    const updated =
      await MonitorModel.findById(monitor._id);

    expect(updated?.consecutiveFailures)
      .toBe(2);

    expect(
      await IncidentModel.countDocuments()
    ).toBe(1);
  });

  // Test 8

  it("processes results in scheduled order", async () => {
    const monitor = await createMonitor();

    const first = createSlotTime(1);

    const second = new Date(
      first.getTime() + CHECK_INTERVAL_MS
    );

    const third = new Date(
      second.getTime() + CHECK_INTERVAL_MS
    );

    // Insert results in reverse order.

    await createCompletedSlot(
      monitor._id,
      third,
      "HEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      second,
      "UNHEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      first,
      "UNHEALTHY"
    );

    await processIncidents(monitor._id);

    const incident =
      await IncidentModel.findOne({
        monitorId: monitor._id,
      });

    expect(incident?.status)
      .toBe("RESOLVED");

    expect(incident?.firstFailureAt)
      .toEqual(first);

    expect(incident?.confirmedAt)
      .toEqual(second);

    expect(incident?.resolvedAt)
      .toEqual(third);
  });

  // Test 9

  it("waits for unresolved earlier slots", async () => {
    const monitor = await createMonitor();

    const pendingTime = createSlotTime(1);

    await ScheduledCheckModel.create({
      monitorId: monitor._id,
      scheduledAt: pendingTime,
      configVersion: 1,
      state: "PENDING",
    });

    await createCompletedSlot(
      monitor._id,
      createSlotTime(2),
      "UNHEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      createSlotTime(3),
      "UNHEALTHY"
    );

    expect(
      await processIncidents(monitor._id)
    ).toBe(0);

    expect(
      await IncidentModel.countDocuments()
    ).toBe(0);
  });

  // Test 10

  it("continues processing after an earlier slot is missed", async () => {
    const monitor = await createMonitor();

    const scheduledAt = createSlotTime(1);

    const pending =
      await ScheduledCheckModel.create({
        monitorId: monitor._id,
        scheduledAt,
        configVersion: 1,
        state: "PENDING",
      });

    await createCompletedSlot(
      monitor._id,
      createSlotTime(2),
      "UNHEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      createSlotTime(3),
      "UNHEALTHY"
    );

    expect(
      await processIncidents(monitor._id)
    ).toBe(0);

    const completedAt = new Date();

    await ScheduledCheckModel.updateOne(
      { _id: pending._id },
      {
        $set: {
          state: "MISSED",
          completedAt,
          expiresAt:
            calculateExpiration(completedAt),
        },
      }
    );

    expect(
      await processIncidents(monitor._id)
    ).toBe(3);

    expect(
      await IncidentModel.countDocuments({
        status: "OPEN",
      })
    ).toBe(1);
  });

  // Test 11

  it("does not process incidents for paused monitors", async () => {
    const monitor = await createMonitor();

    await createCompletedSlot(
      monitor._id,
      createSlotTime(1),
      "UNHEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      createSlotTime(2),
      "UNHEALTHY"
    );

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $set: {
          status: "PAUSED",
          nextCheckAt: null,
        },
      }
    );

    expect(
      await processIncidents(monitor._id)
    ).toBe(0);

    expect(
      await IncidentModel.countDocuments()
    ).toBe(0);
  });

  // Test 12

  it("rolls back incident changes when a required result is missing", async () => {
    const monitor = await createMonitor();

    await createCompletedSlot(
      monitor._id,
      createSlotTime(1),
      "UNHEALTHY"
    );

    await createCompletedSlot(
      monitor._id,
      createSlotTime(2),
      "UNHEALTHY"
    );

    const missing = await createCompletedSlot(
      monitor._id,
      createSlotTime(3),
      "HEALTHY"
    );

    await CheckResultModel.deleteOne({
      _id: missing._id,
    });

    await expect(
      processIncidents(monitor._id)
    ).rejects.toThrow(
      "Completed check result is missing"
    );

    expect(
      await IncidentModel.countDocuments()
    ).toBe(0);

    const updated =
      await MonitorModel.findById(monitor._id);

    expect(updated?.consecutiveFailures)
      .toBe(0);

    expect(updated?.lastProcessedSlotAt)
      .toBeNull();
  });
});