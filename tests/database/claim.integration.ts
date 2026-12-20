import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import mongoose from "mongoose";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  claimNextCheck,
} from "../../lib/monitoring/claim";

import {
  CHECK_INTERVAL_MS,
  CHECK_LEASE_DURATION_MS,
} from "../../lib/monitoring/constants";

const TEST_DATABASE = "tracepoint_integration_test";

const now = new Date("2026-12-06T10:17:00Z");

const monitorId = new mongoose.Types.ObjectId();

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

  await ScheduledCheckModel.createCollection();
  await ScheduledCheckModel.createIndexes();
});

beforeEach(async () => {
  assertTestDatabase();

  await ScheduledCheckModel.deleteMany({});
});

afterAll(async () => {
  try {
    if (mongoose.connection.readyState === 1) {
      assertTestDatabase();

      await ScheduledCheckModel.deleteMany({});
    }
  } finally {
    await mongoose.disconnect();
  }
});

// ==========================================
// Test fixture
// ==========================================

async function createPendingCheck(
  scheduledAt: Date = now
) {
  return ScheduledCheckModel.create({
    monitorId,
    scheduledAt,
    configVersion: 1,
    state: "PENDING",
  });
}

// ==========================================
// Atomic claim integration tests
// ==========================================

describe("Atomic claim database integration", () => {

  // Test 1: Claim an eligible check

  it("claims an eligible pending check", async () => {
    const check = await createPendingCheck();

    const claimed = await claimNextCheck(
      "worker-01",
      now
    );

    expect(claimed).not.toBeNull();

    expect(claimed?._id.toString())
      .toBe(check._id.toString());

    expect(claimed?.state).toBe("CLAIMED");
    expect(claimed?.claimedBy).toBe("worker-01");
    expect(claimed?.claimToken).toBeTruthy();
    expect(claimed?.claimedAt).toEqual(now);

    expect(claimed?.leaseExpiresAt).toEqual(
      new Date(
        now.getTime() + CHECK_LEASE_DURATION_MS
      )
    );

    expect(claimed?.startedAt).toBeNull();
    expect(claimed?.completedAt).toBeNull();
    expect(claimed?.expiresAt).toBeNull();

    const persisted = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(persisted?.state).toBe("CLAIMED");

    expect(persisted?.claimToken)
      .toBe(claimed?.claimToken);
  });

  // Test 2: Empty queue

  it("returns null when no checks exist", async () => {
    const result = await claimNextCheck(
      "worker-01",
      now
    );

    expect(result).toBeNull();
  });

  // Test 3: Future checks

  it("does not claim a future check", async () => {
    const check = await createPendingCheck(
      new Date(now.getTime() + 1000)
    );

    const result = await claimNextCheck(
      "worker-01",
      now
    );

    expect(result).toBeNull();

    const persisted = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(persisted?.state).toBe("PENDING");
  });

  // Test 4: Expired scheduling window

  it("does not claim an outdated check", async () => {
    const check = await createPendingCheck(
      new Date(
        now.getTime() - CHECK_INTERVAL_MS
      )
    );

    const result = await claimNextCheck(
      "worker-01",
      now
    );

    expect(result).toBeNull();

    const persisted = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(persisted?.state).toBe("PENDING");
  });

  // Test 5: Prevent repeated claims

  it("does not claim an already claimed check", async () => {
    await createPendingCheck();

    const first = await claimNextCheck(
      "worker-01",
      now
    );

    const second = await claimNextCheck(
      "worker-02",
      now
    );

    expect(first?.state).toBe("CLAIMED");
    expect(second).toBeNull();
  });

  // Test 6: Concurrent claims

  it("allows only one concurrent claim", async () => {
    const check = await createPendingCheck();

    const results = await Promise.all([
      claimNextCheck("worker-01", now),
      claimNextCheck("worker-02", now),
      claimNextCheck("worker-03", now),
      claimNextCheck("worker-04", now),
      claimNextCheck("worker-05", now),
    ]);

    const successfulClaims = results.filter(
      (result) => result !== null
    );

    expect(successfulClaims).toHaveLength(1);

    expect(
      successfulClaims[0]?._id.toString()
    ).toBe(check._id.toString());

    expect(
      await ScheduledCheckModel.countDocuments({
        state: "CLAIMED",
      })
    ).toBe(1);

    const persisted = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(persisted?.claimedBy)
      .toBe(successfulClaims[0]?.claimedBy);

    expect(persisted?.claimToken)
      .toBe(successfulClaims[0]?.claimToken);
  });

  // Test 7: Oldest eligible check first

  it("claims the oldest eligible check first", async () => {
    await createPendingCheck(now);

    const oldest = await createPendingCheck(
      new Date(now.getTime() - 120000)
    );

    await createPendingCheck(
      new Date(now.getTime() - 60000)
    );

    const claimed = await claimNextCheck(
      "worker-01",
      now
    );

    expect(claimed?._id.toString())
      .toBe(oldest._id.toString());
  });

  // Test 8: Unique claim tokens

  it("generates a unique token for each claim", async () => {
    await createPendingCheck(now);

    await createPendingCheck(
      new Date(now.getTime() - 60000)
    );

    const first = await claimNextCheck(
      "worker-01",
      now
    );

    const second = await claimNextCheck(
      "worker-01",
      now
    );

    expect(first?.claimToken).toBeTruthy();
    expect(second?.claimToken).toBeTruthy();

    expect(first?.claimToken)
      .not.toBe(second?.claimToken);
  });

  // Test 9: Invalid worker ID

  it("rejects an empty worker ID", async () => {
    await expect(
      claimNextCheck("   ", now)
    ).rejects.toThrow("Worker ID is required");
  });

  // Test 10: Invalid date

  it("rejects an invalid claim date", async () => {
    await expect(
      claimNextCheck(
        "worker-01",
        new Date("invalid")
      )
    ).rejects.toThrow(RangeError);
  });
});