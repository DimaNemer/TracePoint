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
  recoverExpiredChecks,
} from "../../lib/monitoring/recovery";

import {
  claimNextCheck,
} from "../../lib/monitoring/claim";

import {
  calculateExpiration,
} from "../../lib/monitoring/retention";

import {
  CHECK_INTERVAL_MS,
  CHECK_LEASE_DURATION_MS,
} from "../../lib/monitoring/constants";

const TEST_DATABASE = "tracepoint_integration_test";

const now = new Date();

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
// Test fixtures
// ==========================================

type TestCheckOptions = {
  state?: "PENDING" | "CLAIMED" | "RUNNING";
  scheduledAt?: Date;
  expired?: boolean;
};

async function createTestCheck(
  options: TestCheckOptions = {}
) {
  const state = options.state ?? "PENDING";

  const scheduledAt =
    options.scheduledAt ??
    new Date(now.getTime() - 120000);

  const expired = options.expired ?? true;

  const claimedAt = new Date(
    now.getTime() -
      (expired ? 60000 : 5000)
  );

  const leaseExpiresAt = new Date(
    claimedAt.getTime() +
      CHECK_LEASE_DURATION_MS
  );

  const hasClaim = state !== "PENDING";

  return ScheduledCheckModel.create({
    monitorId,
    scheduledAt,
    configVersion: 1,
    state,

    claimedBy: hasClaim
      ? "worker-old"
      : null,

    claimToken: hasClaim
      ? "old-claim-token"
      : null,

    claimedAt: hasClaim
      ? claimedAt
      : null,

    leaseExpiresAt: hasClaim
      ? leaseExpiresAt
      : null,

    startedAt: state === "RUNNING"
      ? claimedAt
      : null,
  });
}

// ==========================================
// Recovery integration tests
// ==========================================

describe("Recovery database integration", () => {

  // Test 1: Outdated pending check

  it("marks an outdated pending check as missed", async () => {
    const check = await createTestCheck({
      scheduledAt: new Date(
        now.getTime() - CHECK_INTERVAL_MS
      ),
    });

    const result = await recoverExpiredChecks(now);

    expect(result.missedPending).toBe(1);
    expect(result.totalRecovered).toBe(1);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("MISSED");
    expect(updated?.completedAt).toEqual(now);

    expect(updated?.expiresAt).toEqual(
      calculateExpiration(now)
    );
  });

  // Test 2: Recent pending check

  it("preserves a recent pending check", async () => {
    const check = await createTestCheck();

    const result = await recoverExpiredChecks(now);

    expect(result.totalRecovered).toBe(0);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("PENDING");
    expect(updated?.completedAt).toBeNull();
    expect(updated?.expiresAt).toBeNull();
  });

  // Test 3: Release an eligible expired claim

  it("releases an expired claim within its scheduling window", async () => {
    const check = await createTestCheck({
      state: "CLAIMED",
      expired: true,
    });

    const result = await recoverExpiredChecks(now);

    expect(result.releasedClaims).toBe(1);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("PENDING");

    expect(updated?.claimedBy).toBeNull();
    expect(updated?.claimToken).toBeNull();
    expect(updated?.claimedAt).toBeNull();
    expect(updated?.leaseExpiresAt).toBeNull();
    expect(updated?.startedAt).toBeNull();
    expect(updated?.completedAt).toBeNull();
    expect(updated?.expiresAt).toBeNull();
  });

  // Test 4: Expired and outdated claim

  it("marks an outdated expired claim as missed", async () => {
    const check = await createTestCheck({
      state: "CLAIMED",
      expired: true,
      scheduledAt: new Date(
        now.getTime() - CHECK_INTERVAL_MS
      ),
    });

    const result = await recoverExpiredChecks(now);

    expect(result.missedClaimed).toBe(1);
    expect(result.releasedClaims).toBe(0);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("MISSED");
    expect(updated?.completedAt).toEqual(now);

    expect(updated?.expiresAt).toEqual(
      calculateExpiration(now)
    );
  });

  // Test 5: Preserve valid claims

  it("does not release a valid claim", async () => {
    const check = await createTestCheck({
      state: "CLAIMED",
      expired: false,
    });

    const result = await recoverExpiredChecks(now);

    expect(result.totalRecovered).toBe(0);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("CLAIMED");

    expect(updated?.claimToken)
      .toBe("old-claim-token");
  });

  // Test 6: Interrupted execution

  it("marks an expired running check as interrupted", async () => {
    const check = await createTestCheck({
      state: "RUNNING",
      expired: true,
    });

    const result = await recoverExpiredChecks(now);

    expect(result.interruptedRunning).toBe(1);
    expect(result.releasedClaims).toBe(0);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("INTERRUPTED");
    expect(updated?.startedAt).not.toBeNull();
    expect(updated?.completedAt).toEqual(now);

    expect(updated?.expiresAt).toEqual(
      calculateExpiration(now)
    );

    // Interrupted checks must never be reclaimed.
    const claimed = await claimNextCheck(
      "worker-new",
      now
    );

    expect(claimed).toBeNull();
  });

  // Test 7: Preserve valid running checks

  it("does not interrupt a valid running check", async () => {
    const check = await createTestCheck({
      state: "RUNNING",
      expired: false,
    });

    const result = await recoverExpiredChecks(now);

    expect(result.totalRecovered).toBe(0);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("RUNNING");
    expect(updated?.completedAt).toBeNull();
    expect(updated?.expiresAt).toBeNull();
  });

  // Test 8: Generate a new reservation token

  it("generates a new token when reclaiming a released check", async () => {
    const check = await createTestCheck({
      state: "CLAIMED",
      expired: true,
    });

    await recoverExpiredChecks(now);

    const claimed = await claimNextCheck(
      "worker-new",
      now
    );

    expect(claimed?._id.toString())
      .toBe(check._id.toString());

    expect(claimed?.state).toBe("CLAIMED");

    expect(claimed?.claimedBy)
      .toBe("worker-new");

    expect(claimed?.claimToken).toBeTruthy();

    expect(claimed?.claimToken)
      .not.toBe("old-claim-token");

    expect(claimed?.leaseExpiresAt).toEqual(
      new Date(
        now.getTime() + CHECK_LEASE_DURATION_MS
      )
    );
  });

  // Test 9: Recovery idempotency

  it("does not repeat completed recovery transitions", async () => {
    const check = await createTestCheck({
      state: "RUNNING",
      expired: true,
    });

    const first = await recoverExpiredChecks(now);

    const second = await recoverExpiredChecks(now);

    expect(first.totalRecovered).toBe(1);
    expect(second.totalRecovered).toBe(0);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("INTERRUPTED");
    expect(updated?.completedAt).toEqual(now);
  });

  // Test 10: Invalid date

  it("rejects an invalid recovery date", async () => {
    await expect(
      recoverExpiredChecks(
        new Date("invalid")
      )
    ).rejects.toThrow(RangeError);
  });
});