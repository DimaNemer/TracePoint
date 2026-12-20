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
import { ScheduledCheckModel } from "../../models/scheduled-check";

import {
  scheduleMonitor,
  runSchedulerCycle,
} from "../../lib/monitoring/scheduler";

import {
  CHECK_INTERVAL_MS,
  MAX_MISSED_SLOTS_PER_MONITOR,
} from "../../lib/monitoring/constants";

const TEST_DATABASE = "tracepoint_integration_test";

const now = new Date("2026-12-06T10:17:00Z");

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
  await ScheduledCheckModel.createCollection();

  await MonitorModel.createIndexes();
  await ScheduledCheckModel.createIndexes();
});

beforeEach(async () => {
  assertTestDatabase();

  await ScheduledCheckModel.deleteMany({});
  await MonitorModel.deleteMany({});
});

afterAll(async () => {
  try {
    if (mongoose.connection.readyState === 1) {
      assertTestDatabase();

      await ScheduledCheckModel.deleteMany({});
      await MonitorModel.deleteMany({});
    }
  } finally {
    await mongoose.disconnect();
  }
});

// ==========================================
// Test fixture
// ==========================================

type TestMonitorOptions = {
  status?: "ACTIVE" | "PAUSED" | "DELETING";
  nextCheckAt?: Date | null;
};

async function createTestMonitor(
  options: TestMonitorOptions = {}
) {
  return MonitorModel.create({
    ownerId,
    name: "Scheduler Test API",
    url: "https://example.com/health",
    method: "GET",
    expectedStatuses: [200],
    status: "ACTIVE",
    configVersion: 1,
    nextCheckAt: now,
    ...options,
  });
}

// ==========================================
// Scheduler integration tests
// ==========================================

describe("Scheduler database integration", () => {

  // Test 1: Schedule a due monitor

  it("schedules a due monitor", async () => {
    const monitor = await createTestMonitor();

    const result = await scheduleMonitor(
      monitor._id,
      now
    );

    expect(result.scheduled).toBe(true);

    const checks = await ScheduledCheckModel
      .find({ monitorId: monitor._id })
      .lean();

    expect(checks).toHaveLength(1);
    expect(checks[0].state).toBe("PENDING");
    expect(checks[0].scheduledAt).toEqual(now);

    const updatedMonitor = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updatedMonitor?.nextCheckAt).toEqual(
      new Date(now.getTime() + CHECK_INTERVAL_MS)
    );

  expect(updatedMonitor?.lastScheduledAt).toBeNull();
  });

  // Test 2: Skip future monitors

  it("does not schedule a future monitor", async () => {
    const monitor = await createTestMonitor({
      nextCheckAt: new Date(
        now.getTime() + CHECK_INTERVAL_MS
      ),
    });

    const result = await scheduleMonitor(
      monitor._id,
      now
    );

    expect(result.scheduled).toBe(false);

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(0);
  });

  // Test 3: Skip paused monitors

  it("does not schedule a paused monitor", async () => {
    const monitor = await createTestMonitor({
      status: "PAUSED",
      nextCheckAt: now,
    });

    const result = await scheduleMonitor(
      monitor._id,
      now
    );

    expect(result.scheduled).toBe(false);

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(0);
  });

  // Test 4: Skip deleting monitors

  it("does not schedule a deleting monitor", async () => {
    const monitor = await createTestMonitor({
      status: "DELETING",
      nextCheckAt: now,
    });

    const result = await scheduleMonitor(
      monitor._id,
      now
    );

    expect(result.scheduled).toBe(false);

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(0);
  });

  // Test 5: Handle missed checks

  it("records missed slots after downtime", async () => {
    const monitor = await createTestMonitor({
      nextCheckAt: new Date(
        "2026-12-06T10:00:00Z"
      ),
    });

    const result = await scheduleMonitor(
      monitor._id,
      now
    );

    expect(result.scheduled).toBe(true);
    expect(result.missedCount).toBe(3);

    const checks = await ScheduledCheckModel
      .find({ monitorId: monitor._id })
      .sort({ scheduledAt: 1 })
      .lean();

    expect(checks).toHaveLength(4);

    expect(checks.map((check) => check.state))
      .toEqual([
        "MISSED",
        "MISSED",
        "MISSED",
        "PENDING",
      ]);

    expect(checks[3].scheduledAt).toEqual(
      new Date("2026-12-06T10:15:00Z")
    );

    const updatedMonitor = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updatedMonitor?.nextCheckAt).toEqual(
      new Date("2026-12-06T10:20:00Z")
    );
  });

  // Test 6: Prevent sequential duplicates

  it("prevents duplicate sequential scheduling", async () => {
    const monitor = await createTestMonitor();

    const first = await scheduleMonitor(
      monitor._id,
      now
    );

    const second = await scheduleMonitor(
      monitor._id,
      now
    );

    expect(first.scheduled).toBe(true);
    expect(second.scheduled).toBe(false);

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(1);
  });

  // Test 7: Prevent concurrent duplicates

  it("prevents duplicate concurrent scheduling", async () => {
    const monitor = await createTestMonitor();

    const results = await Promise.all([
      scheduleMonitor(monitor._id, now),
      scheduleMonitor(monitor._id, now),
      scheduleMonitor(monitor._id, now),
      scheduleMonitor(monitor._id, now),
      scheduleMonitor(monitor._id, now),
    ]);

    const successfulSchedules = results.filter(
      (result) => result.scheduled
    );

    expect(successfulSchedules).toHaveLength(1);

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(1);
  });

  // Test 8: Verify transaction rollback

  it("rolls back the cursor when insertion fails", async () => {
    const monitor = await createTestMonitor();

    // Force a duplicate-key conflict.
    await ScheduledCheckModel.create({
      monitorId: monitor._id,
      scheduledAt: now,
      configVersion: 1,
      state: "PENDING",
    });

    await expect(
      scheduleMonitor(monitor._id, now)
    ).rejects.toMatchObject({
      code: 11000,
    });

    const updatedMonitor = await MonitorModel
      .findById(monitor._id)
      .lean();

    expect(updatedMonitor?.nextCheckAt)
      .toEqual(now);

    expect(updatedMonitor?.lastScheduledAt)
      .toBeNull();

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
      })
    ).toBe(1);
  });

  // Test 9: Limit missed records

  it("limits missed records after long downtime", async () => {
    const monitor = await createTestMonitor({
      nextCheckAt: new Date(
        now.getTime() - 288 * CHECK_INTERVAL_MS
      ),
    });

    const result = await scheduleMonitor(
      monitor._id,
      now
    );

    expect(result.scheduled).toBe(true);

    expect(result.missedCount).toBe(
      MAX_MISSED_SLOTS_PER_MONITOR
    );

    expect(result.omittedMissedCount).toBe(
      288 - MAX_MISSED_SLOTS_PER_MONITOR
    );

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
        state: "MISSED",
      })
    ).toBe(MAX_MISSED_SLOTS_PER_MONITOR);

    expect(
      await ScheduledCheckModel.countDocuments({
        monitorId: monitor._id,
        state: "PENDING",
      })
    ).toBe(1);
  });

  // Test 10: Verify scheduler cycle filtering

  it("scheduler cycle selects only due active monitors", async () => {
    const active = await createTestMonitor();

    await createTestMonitor({
      status: "PAUSED",
    });

    await createTestMonitor({
      status: "DELETING",
    });

    await createTestMonitor({
      nextCheckAt: new Date(
        now.getTime() + CHECK_INTERVAL_MS
      ),
    });

    await createTestMonitor({
      nextCheckAt: null,
    });

    const summary = await runSchedulerCycle(now);

    expect(summary.dueMonitors).toBe(1);
    expect(summary.scheduledChecks).toBe(1);
    expect(summary.failedMonitors).toBe(0);

    const checks = await ScheduledCheckModel
      .find()
      .lean();

    expect(checks).toHaveLength(1);

    expect(checks[0].monitorId.toString())
      .toBe(active._id.toString());
  });
});