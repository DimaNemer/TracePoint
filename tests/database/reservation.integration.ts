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
  finalizeReservation,
} from "../../lib/monitoring/reservation";

import {
  verifyDispatchReservation,
} from "../../lib/monitoring/dispatch";

import {
  CHECK_LEASE_DURATION_MS,
  REQUEST_TIMEOUT_MS,
  DISPATCH_SAFETY_MARGIN_MS,
} from "../../lib/monitoring/constants";

import {
  calculateExpiration,
} from "../../lib/monitoring/retention";

const TEST_DATABASE = "tracepoint_integration_test";

const workerId = "reservation-worker";

const requiredLeaseMs =
  REQUEST_TIMEOUT_MS +
  DISPATCH_SAFETY_MARGIN_MS;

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

async function createReservation(
  state: "CLAIMED" | "RUNNING" = "RUNNING"
) {
  const now = new Date();

  const claimToken =
    new mongoose.Types.ObjectId().toString();

  const leaseExpiresAt = new Date(
    now.getTime() + CHECK_LEASE_DURATION_MS
  );

  const check = await ScheduledCheckModel.create({
    monitorId: new mongoose.Types.ObjectId(),
    scheduledAt: now,
    configVersion: 1,
    state,

    claimedBy: workerId,
    claimToken,
    claimedAt: now,
    leaseExpiresAt,

    startedAt:
      state === "RUNNING" ? now : null,
  });

  return {
    check,
    now,
    leaseExpiresAt,

    reservation: {
      checkId: check._id,
      workerId,
      claimToken,
    },
  };
}

// ==========================================
// Reservation finalization tests
// ==========================================

describe("Reservation finalization", () => {

  // Test 1

  it("finalizes a claimed check as MISSED", async () => {
    const { check, now, reservation } =
      await createReservation("CLAIMED");

    const result = await finalizeReservation(
      {
        ...reservation,
        expectedState: "CLAIMED",
        terminalState: "MISSED",
      },
      now
    );

    expect(result.finalized).toBe(true);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("MISSED");

    expect(updated?.startedAt).toBeNull();

    expect(updated?.completedAt).toEqual(now);

    expect(updated?.expiresAt).toEqual(
      calculateExpiration(now)
    );
  });

  // Test 2

  it("finalizes a running check as INTERRUPTED", async () => {
    const { check, now, reservation } =
      await createReservation();

    const result = await finalizeReservation(
      {
        ...reservation,
        expectedState: "RUNNING",
        terminalState: "INTERRUPTED",
      },
      now
    );

    expect(result.finalized).toBe(true);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("INTERRUPTED");

    expect(updated?.startedAt).toEqual(now);

    expect(updated?.completedAt).toEqual(now);

    expect(updated?.expiresAt).toEqual(
      calculateExpiration(now)
    );
  });

  // Test 3

  it("rejects finalization by another worker", async () => {
    const { check, now, reservation } =
      await createReservation();

    const result = await finalizeReservation(
      {
        ...reservation,
        workerId: "different-worker",
        expectedState: "RUNNING",
        terminalState: "INTERRUPTED",
      },
      now
    );

    expect(result.finalized).toBe(false);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("RUNNING");
  });

  // Test 4

  it("rejects an incorrect claim token", async () => {
    const { check, now, reservation } =
      await createReservation();

    const result = await finalizeReservation(
      {
        ...reservation,
        claimToken: "invalid-token",
        expectedState: "RUNNING",
        terminalState: "INTERRUPTED",
      },
      now
    );

    expect(result.finalized).toBe(false);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("RUNNING");
  });

  // Test 5

  it("rejects finalization when the lease expires", async () => {
    const {
      check,
      reservation,
      leaseExpiresAt,
    } = await createReservation();

    const result = await finalizeReservation(
      {
        ...reservation,
        expectedState: "RUNNING",
        terminalState: "INTERRUPTED",
      },
      leaseExpiresAt
    );

    expect(result.finalized).toBe(false);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("RUNNING");
  });

  // Test 6

  it("rejects an incorrect expected state", async () => {
    const { check, now, reservation } =
      await createReservation("CLAIMED");

    const result = await finalizeReservation(
      {
        ...reservation,
        expectedState: "RUNNING",
        terminalState: "INTERRUPTED",
      },
      now
    );

    expect(result.finalized).toBe(false);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("CLAIMED");
  });

  // Test 7

  it("does not finalize a terminal check twice", async () => {
    const { now, reservation } =
      await createReservation();

    const input = {
      ...reservation,
      expectedState: "RUNNING" as const,
      terminalState: "INTERRUPTED" as const,
    };

    const first = await finalizeReservation(
      input,
      now
    );

    const second = await finalizeReservation(
      input,
      now
    );

    expect(first.finalized).toBe(true);
    expect(second.finalized).toBe(false);
  });

  // Test 8

  it("allows only one concurrent finalization", async () => {
    const { check, now, reservation } =
      await createReservation();

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        finalizeReservation(
          {
            ...reservation,
            expectedState: "RUNNING",
            terminalState: "INTERRUPTED",
          },
          now
        )
      )
    );

    expect(
      results.filter(
        (result) => result.finalized
      )
    ).toHaveLength(1);

    const updated = await ScheduledCheckModel
      .findById(check._id)
      .lean();

    expect(updated?.state).toBe("INTERRUPTED");
  });

  // Test 9

  it("rejects an invalid finalization date", async () => {
    const { reservation } =
      await createReservation();

    await expect(
      finalizeReservation(
        {
          ...reservation,
          expectedState: "RUNNING",
          terminalState: "INTERRUPTED",
        },
        new Date("invalid")
      )
    ).rejects.toThrow(
      "Invalid finalization date"
    );
  });
});

// ==========================================
// Dispatch verification tests
// ==========================================

describe("Dispatch reservation verification", () => {

  // Test 10

  it("allows a valid running reservation", async () => {
    const { now, reservation } =
      await createReservation();

    const result =
      await verifyDispatchReservation(
        reservation,
        now
      );

    expect(result).toEqual({
      allowed: true,
      remainingLeaseMs: CHECK_LEASE_DURATION_MS,
    });
  });

  // Test 11

  it("allows exactly the required remaining lease", async () => {
    const { reservation, leaseExpiresAt } =
      await createReservation();

    const dispatchTime = new Date(
      leaseExpiresAt.getTime() - requiredLeaseMs
    );

    const result =
      await verifyDispatchReservation(
        reservation,
        dispatchTime
      );

    expect(result).toEqual({
      allowed: true,
      remainingLeaseMs: requiredLeaseMs,
    });
  });

  // Test 12

  it("rejects a lease below the required duration", async () => {
    const { reservation, leaseExpiresAt } =
      await createReservation();

    const dispatchTime = new Date(
      leaseExpiresAt.getTime() -
        requiredLeaseMs + 1
    );

    const result =
      await verifyDispatchReservation(
        reservation,
        dispatchTime
      );

    expect(result).toEqual({
      allowed: false,
      reason: "INSUFFICIENT_LEASE",
    });
  });

  // Test 13

  it("rejects an expired lease", async () => {
    const { reservation, leaseExpiresAt } =
      await createReservation();

    const result =
      await verifyDispatchReservation(
        reservation,
        leaseExpiresAt
      );

    expect(result).toEqual({
      allowed: false,
      reason: "INSUFFICIENT_LEASE",
    });
  });

  // Test 14

  it("rejects a check that is only CLAIMED", async () => {
    const { now, reservation } =
      await createReservation("CLAIMED");

    const result =
      await verifyDispatchReservation(
        reservation,
        now
      );

    expect(result).toEqual({
      allowed: false,
      reason: "INVALID_RESERVATION",
    });
  });

  // Test 15

  it("rejects dispatch by another worker", async () => {
    const { now, reservation } =
      await createReservation();

    const result =
      await verifyDispatchReservation(
        {
          ...reservation,
          workerId: "different-worker",
        },
        now
      );

    expect(result).toEqual({
      allowed: false,
      reason: "INVALID_RESERVATION",
    });
  });

  // Test 16

  it("rejects dispatch with an incorrect token", async () => {
    const { now, reservation } =
      await createReservation();

    const result =
      await verifyDispatchReservation(
        {
          ...reservation,
          claimToken: "invalid-token",
        },
        now
      );

    expect(result).toEqual({
      allowed: false,
      reason: "INVALID_RESERVATION",
    });
  });

  // Test 17

  it("rejects dispatch after finalization", async () => {
    const { now, reservation } =
      await createReservation();

    await finalizeReservation(
      {
        ...reservation,
        expectedState: "RUNNING",
        terminalState: "INTERRUPTED",
      },
      now
    );

    const result =
      await verifyDispatchReservation(
        reservation,
        now
      );

    expect(result).toEqual({
      allowed: false,
      reason: "INVALID_RESERVATION",
    });
  });

  // Test 18

  it("rejects a nonexistent reservation", async () => {
    const result =
      await verifyDispatchReservation({
        checkId: new mongoose.Types.ObjectId(),
        workerId,
        claimToken: "missing-token",
      });

    expect(result).toEqual({
      allowed: false,
      reason: "INVALID_RESERVATION",
    });
  });

  // Test 19

  it("rejects an invalid dispatch date", async () => {
    const { reservation } =
      await createReservation();

    await expect(
      verifyDispatchReservation(
        reservation,
        new Date("invalid")
      )
    ).rejects.toThrow(
      "Invalid dispatch date"
    );
  });
});