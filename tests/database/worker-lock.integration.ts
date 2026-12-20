import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  vi,
} from "vitest";

import mongoose from "mongoose";

import {
  WorkerLockModel,
} from "../../models/worker-lock";


import {
  WORKER_LOCK_ID,
  WORKER_LEASE_DURATION_MS,
  WORKER_HEARTBEAT_INTERVAL_MS,
} from "../../lib/monitoring/constants";

import {
  initializeWorkerLock,
  acquireWorkerLock,
  renewWorkerLock,
  verifyWorkerLock,
  releaseWorkerLock,
  recoverExpiredWorkerLock,
} from "../../lib/monitoring/worker-lock";

import {
  releaseWorkerLockWithRetry,
} from "../../lib/monitoring/release-worker-lock-with-retry";

const TEST_DATABASE = "tracepoint_integration_test";

const workerId = "worker-01";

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

  await WorkerLockModel.createCollection();
  await WorkerLockModel.createIndexes();
});

beforeEach(async () => {
  assertTestDatabase();

  await WorkerLockModel.deleteMany({});
});

afterAll(async () => {
  try {
    if (mongoose.connection.readyState === 1) {
      assertTestDatabase();

      await WorkerLockModel.deleteMany({});
    }
  } finally {
    await mongoose.disconnect();
  }
});

// ==========================================
// Test fixtures
// ==========================================

async function createOwnership(
  id = workerId
) {
  const now = new Date();

  const result = await acquireWorkerLock(
    id,
    now
  );

  if (!result.acquired) {
    throw new Error(
      "Failed to acquire test worker lock"
    );
  }

  return {
    now,

    ownership: {
      workerId: result.workerId,
      lockToken: result.lockToken,
    },

    leaseExpiresAt: result.leaseExpiresAt,
  };
}

// ==========================================
// Worker lock integration tests
// ==========================================

describe("Global worker lock", () => {

  // Test 1: Initialization

  it("initializes the singleton worker lock", async () => {
    await initializeWorkerLock();

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .select("+lockToken")
      .lean();

    expect(lock).not.toBeNull();

    expect(lock?.ownerId).toBeNull();
    expect(lock?.lockToken).toBeNull();
    expect(lock?.leaseExpiresAt).toBeNull();

    expect(
      await WorkerLockModel.countDocuments()
    ).toBe(1);
  });

  // Test 2: Repeated initialization

  it("does not create duplicate lock documents", async () => {
    await Promise.all(
      Array.from({ length: 5 }, () =>
        initializeWorkerLock()
      )
    );

    expect(
      await WorkerLockModel.countDocuments()
    ).toBe(1);
  });

  // Test 3: Successful acquisition

  it("acquires global worker ownership", async () => {
    const now = new Date();

    const result = await acquireWorkerLock(
      workerId,
      now
    );

    expect(result.acquired).toBe(true);

    if (!result.acquired) {
      throw new Error("Expected acquisition");
    }

    expect(result.workerId).toBe(workerId);
    expect(result.lockToken).toBeTruthy();

    expect(result.acquiredAt).toEqual(now);

    expect(result.leaseExpiresAt).toEqual(
      new Date(
        now.getTime() +
          WORKER_LEASE_DURATION_MS
      )
    );

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .select("+lockToken")
      .lean();

    expect(lock?.ownerId).toBe(workerId);

    expect(lock?.lockToken).toBe(
      result.lockToken
    );

    expect(lock?.heartbeatAt).toEqual(now);
  });

  // Test 4: Second worker rejected

  it("rejects acquisition by a second worker", async () => {
    await createOwnership();

    const result = await acquireWorkerLock(
      "worker-02"
    );

    expect(result).toEqual({
      acquired: false,
      reason: "LOCK_UNAVAILABLE",
    });
  });

  // Test 5: Concurrent acquisition

  it("allows only one concurrent worker to acquire ownership", async () => {
    const now = new Date();

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        acquireWorkerLock(
          `worker-${index}`,
          now
        )
      )
    );

    const acquired = results.filter(
      (result) => result.acquired
    );

    const rejected = results.filter(
      (result) => !result.acquired
    );

    expect(acquired).toHaveLength(1);
    expect(rejected).toHaveLength(4);

    expect(
      await WorkerLockModel.countDocuments()
    ).toBe(1);
  });

  // Test 6: Same worker cannot acquire twice

  it("rejects repeated acquisition by the same worker", async () => {
    await createOwnership();

    const result = await acquireWorkerLock(
      workerId
    );

    expect(result.acquired).toBe(false);
  });

  // Test 7: Heartbeat renewal

  it("extends the worker lease after a heartbeat", async () => {
    const { now, ownership } =
      await createOwnership();

    const heartbeatTime = new Date(
      now.getTime() +
        WORKER_HEARTBEAT_INTERVAL_MS
    );

    const result = await renewWorkerLock(
      ownership,
      heartbeatTime
    );

    expect(result.renewed).toBe(true);

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .lean();

    expect(lock?.heartbeatAt).toEqual(
      heartbeatTime
    );

    expect(lock?.leaseExpiresAt).toEqual(
      new Date(
        heartbeatTime.getTime() +
          WORKER_LEASE_DURATION_MS
      )
    );
  });

  // Test 8: Older heartbeat

  it("does not shorten a lease with an older heartbeat", async () => {
    const { now, ownership } =
      await createOwnership();

    const newerHeartbeat = new Date(
      now.getTime() + 20000
    );

    const olderHeartbeat = new Date(
      now.getTime() + 10000
    );

    await renewWorkerLock(
      ownership,
      newerHeartbeat
    );

    await renewWorkerLock(
      ownership,
      olderHeartbeat
    );

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .lean();

    expect(lock?.heartbeatAt).toEqual(
      newerHeartbeat
    );

    expect(lock?.leaseExpiresAt).toEqual(
      new Date(
        newerHeartbeat.getTime() +
          WORKER_LEASE_DURATION_MS
      )
    );
  });

  // Test 9: Wrong worker

  it("rejects heartbeat renewal by another worker", async () => {
    const { now, ownership } =
      await createOwnership();

    const result = await renewWorkerLock(
      {
        ...ownership,
        workerId: "different-worker",
      },
      now
    );

    expect(result.renewed).toBe(false);
  });

  // Test 10: Wrong token

  it("rejects heartbeat renewal with an incorrect token", async () => {
    const { now, ownership } =
      await createOwnership();

    const result = await renewWorkerLock(
      {
        ...ownership,
        lockToken: "invalid-token",
      },
      now
    );

    expect(result.renewed).toBe(false);
  });

  // Test 11: Expired lease

  it("rejects renewal at the lease expiration boundary", async () => {
    const { ownership, leaseExpiresAt } =
      await createOwnership();

    const result = await renewWorkerLock(
      ownership,
      leaseExpiresAt
    );

    expect(result.renewed).toBe(false);
  });

  // Test 12: Fail-closed acquisition

  it("does not automatically replace an expired worker", async () => {
    const { leaseExpiresAt } =
      await createOwnership();

    const futureTime = new Date(
      leaseExpiresAt.getTime() + 1000
    );

    const result = await acquireWorkerLock(
      "replacement-worker",
      futureTime
    );

    expect(result).toEqual({
      acquired: false,
      reason: "LOCK_UNAVAILABLE",
    });

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .lean();

    expect(lock?.ownerId).toBe(workerId);
  });

  // Test 13: Valid ownership

  it("verifies valid worker ownership", async () => {
    const {
      now,
      ownership,
      leaseExpiresAt,
    } = await createOwnership();

    const result = await verifyWorkerLock(
      ownership,
      now
    );

    expect(result).toEqual({
      owned: true,
      leaseExpiresAt,
    });
  });

  // Test 14: Expired ownership

  it("rejects verification of expired ownership", async () => {
    const { ownership, leaseExpiresAt } =
      await createOwnership();

    const result = await verifyWorkerLock(
      ownership,
      leaseExpiresAt
    );

    expect(result).toEqual({
      owned: false,
    });
  });

  // Test 15: Invalid ownership token

  it("rejects ownership verification with an invalid token", async () => {
    const { now, ownership } =
      await createOwnership();

    const result = await verifyWorkerLock(
      {
        ...ownership,
        lockToken: "invalid-token",
      },
      now
    );

    expect(result.owned).toBe(false);
  });

  // Test 16: Successful release

  it("releases worker ownership", async () => {
    const { ownership } =
      await createOwnership();

    const result = await releaseWorkerLock(
      ownership
    );

    expect(result.released).toBe(true);

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .select("+lockToken")
      .lean();

    expect(lock?.ownerId).toBeNull();
    expect(lock?.lockToken).toBeNull();
    expect(lock?.acquiredAt).toBeNull();
    expect(lock?.heartbeatAt).toBeNull();
    expect(lock?.leaseExpiresAt).toBeNull();
  });

  // Test 17: Incorrect release token

  it("rejects release with an incorrect token", async () => {
    const { ownership } =
      await createOwnership();

    const result = await releaseWorkerLock({
      ...ownership,
      lockToken: "invalid-token",
    });

    expect(result.released).toBe(false);

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .lean();

    expect(lock?.ownerId).toBe(workerId);
  });

  // Test 18: New ownership after release

  it("allows another worker to acquire a released lock", async () => {
    const { ownership } =
      await createOwnership();

    await releaseWorkerLock(ownership);

    const result = await acquireWorkerLock(
      "worker-02"
    );

    expect(result.acquired).toBe(true);

    if (!result.acquired) {
      throw new Error("Expected acquisition");
    }

    expect(result.workerId).toBe("worker-02");

    expect(result.lockToken).not.toBe(
      ownership.lockToken
    );
  });

  // Test 19: Stale ownership protection

  it("prevents stale ownership from modifying a newly acquired lock", async () => {
    const first = await createOwnership();

    await releaseWorkerLock(first.ownership);

    // Reuse the same worker ID deliberately.

    const second = await createOwnership();

    expect(
      second.ownership.lockToken
    ).not.toBe(
      first.ownership.lockToken
    );

    const renewal = await renewWorkerLock(
      first.ownership,
      second.now
    );

    const release = await releaseWorkerLock(
      first.ownership
    );

    const verification = await verifyWorkerLock(
      first.ownership,
      second.now
    );

    expect(renewal.renewed).toBe(false);
    expect(release.released).toBe(false);
    expect(verification.owned).toBe(false);

    const current = await verifyWorkerLock(
      second.ownership,
      second.now
    );

    expect(current.owned).toBe(true);
  });

  // Test 20: Invalid worker ID

  it("rejects an empty worker ID", async () => {
    await expect(
      acquireWorkerLock("   ")
    ).rejects.toThrow(
      "Worker ID is required"
    );
  });

  // Test 21: Invalid date

  it("rejects an invalid acquisition date", async () => {
    await expect(
      acquireWorkerLock(
        workerId,
        new Date("invalid")
      )
    ).rejects.toThrow(
      "Invalid worker lock date"
    );
  });

  // Test 22: Repeated release

  it("does not release the same ownership twice", async () => {
    const { ownership } =
      await createOwnership();

    const first = await releaseWorkerLock(
      ownership
    );

    const second = await releaseWorkerLock(
      ownership
    );

    expect(first.released).toBe(true);
    expect(second.released).toBe(false);
  });

  // Test 23: Operator confirmation required

it("rejects recovery without operator confirmation", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const result = await recoverExpiredWorkerLock(
    {
      expectedWorkerId: ownership.workerId,
      confirmedStopped: false,
    },
    leaseExpiresAt
  );

  expect(result).toEqual({
    recovered: false,
    reason: "CONFIRMATION_REQUIRED",
  });

  const lock = await WorkerLockModel
    .findById(WORKER_LOCK_ID)
    .lean();

  expect(lock?.ownerId).toBe(ownership.workerId);
});

// Test 24: Missing lock

it("reports when the worker lock does not exist", async () => {
  const result = await recoverExpiredWorkerLock({
    expectedWorkerId: workerId,
    confirmedStopped: true,
  });

  expect(result).toEqual({
    recovered: false,
    reason: "LOCK_NOT_FOUND",
  });

  expect(
    await WorkerLockModel.countDocuments()
  ).toBe(0);
});

// Test 25: Available lock

it("does not recover an already available lock", async () => {
  await initializeWorkerLock();

  const result = await recoverExpiredWorkerLock({
    expectedWorkerId: workerId,
    confirmedStopped: true,
  });

  expect(result).toEqual({
    recovered: false,
    reason: "LOCK_AVAILABLE",
  });
});

// Test 26: Invalid lock state

it("rejects recovery of an inconsistent lock", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  await WorkerLockModel.updateOne(
    { _id: WORKER_LOCK_ID },
    {
      $set: {
        lockToken: null,
      },
    }
  );

  const result = await recoverExpiredWorkerLock(
    {
      expectedWorkerId: ownership.workerId,
      confirmedStopped: true,
    },
    leaseExpiresAt
  );

  expect(result).toEqual({
    recovered: false,
    reason: "INVALID_LOCK_STATE",
  });
});

// Test 27: Incorrect worker identity

it("rejects recovery for a different worker", async () => {
  const { leaseExpiresAt } =
    await createOwnership();

  const result = await recoverExpiredWorkerLock(
    {
      expectedWorkerId: "different-worker",
      confirmedStopped: true,
    },
    leaseExpiresAt
  );

  expect(result).toEqual({
    recovered: false,
    reason: "OWNER_MISMATCH",
  });
});

// Test 28: Active lease protection

it("does not recover a worker with an active lease", async () => {
  const { now, ownership } =
    await createOwnership();

  const result = await recoverExpiredWorkerLock(
    {
      expectedWorkerId: ownership.workerId,
      confirmedStopped: true,
    },
    now
  );

  expect(result).toEqual({
    recovered: false,
    reason: "LEASE_ACTIVE",
  });

  const verification = await verifyWorkerLock(
    ownership,
    now
  );

  expect(verification.owned).toBe(true);
});
// Test 29: Successful expired lock recovery

it("recovers an expired worker lock", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const futureTime = new Date(
    leaseExpiresAt.getTime() + 1000
  );

  const result = await recoverExpiredWorkerLock(
    {
      expectedWorkerId: ownership.workerId,
      confirmedStopped: true,
    },
    futureTime
  );

  expect(result).toEqual({
    recovered: true,
    previousWorkerId: ownership.workerId,
  });

  const lock = await WorkerLockModel
    .findById(WORKER_LOCK_ID)
    .select("+lockToken")
    .lean();

  expect(lock).not.toBeNull();
  expect(lock?.ownerId).toBeNull();
  expect(lock?.lockToken).toBeNull();
  expect(lock?.acquiredAt).toBeNull();
  expect(lock?.heartbeatAt).toBeNull();
  expect(lock?.leaseExpiresAt).toBeNull();
});

// Test 30: Exact expiration boundary

it("allows recovery at the exact lease expiration time", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const result = await recoverExpiredWorkerLock(
    {
      expectedWorkerId: ownership.workerId,
      confirmedStopped: true,
    },
    leaseExpiresAt
  );

  expect(result.recovered).toBe(true);
});

// Test 31: Repeated recovery

it("does not recover the same lock twice", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const options = {
    expectedWorkerId: ownership.workerId,
    confirmedStopped: true,
  };

  const first = await recoverExpiredWorkerLock(
    options,
    leaseExpiresAt
  );

  const second = await recoverExpiredWorkerLock(
    options,
    leaseExpiresAt
  );

  expect(first.recovered).toBe(true);

  expect(second).toEqual({
    recovered: false,
    reason: "LOCK_AVAILABLE",
  });
});

// Test 32: New worker after recovery

it("allows a new worker to acquire a recovered lock", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const recovery = await recoverExpiredWorkerLock(
    {
      expectedWorkerId: ownership.workerId,
      confirmedStopped: true,
    },
    leaseExpiresAt
  );

  expect(recovery.recovered).toBe(true);

  const replacement = await acquireWorkerLock(
    "replacement-worker",
    leaseExpiresAt
  );

  expect(replacement.acquired).toBe(true);

  if (!replacement.acquired) {
    throw new Error("Expected worker acquisition");
  }

  expect(replacement.lockToken).not.toBe(
    ownership.lockToken
  );
});

// Test 33: Concurrent recovery

it("allows only one concurrent recovery to succeed", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      recoverExpiredWorkerLock(
        {
          expectedWorkerId: ownership.workerId,
          confirmedStopped: true,
        },
        leaseExpiresAt
      )
    )
  );

  const successful = results.filter(
    (result) => result.recovered
  );

  const rejected = results.filter(
    (result) => !result.recovered
  );

  expect(successful).toHaveLength(1);
  expect(rejected).toHaveLength(4);

  for (const result of rejected) {
    if (!result.recovered) {
      expect([
        "LOCK_CHANGED",
        "LOCK_AVAILABLE",
      ]).toContain(result.reason);
    }
  }
});

// Test 34: Previous ownership protection

it("prevents a recovered worker from modifying new ownership", async () => {
  const first = await createOwnership();

  const recovery = await recoverExpiredWorkerLock(
    {
      expectedWorkerId: first.ownership.workerId,
      confirmedStopped: true,
    },
    first.leaseExpiresAt
  );

  expect(recovery.recovered).toBe(true);

  // Deliberately reuse the same worker ID.

  const second = await acquireWorkerLock(
    first.ownership.workerId,
    first.leaseExpiresAt
  );

  if (!second.acquired) {
    throw new Error("Expected worker acquisition");
  }

  const renewal = await renewWorkerLock(
    first.ownership,
    first.leaseExpiresAt
  );

  const release = await releaseWorkerLock(
    first.ownership
  );

  const verification = await verifyWorkerLock(
    first.ownership,
    first.leaseExpiresAt
  );

  expect(renewal.renewed).toBe(false);
  expect(release.released).toBe(false);
  expect(verification.owned).toBe(false);

  const current = await verifyWorkerLock(
    {
      workerId: second.workerId,
      lockToken: second.lockToken,
    },
    first.leaseExpiresAt
  );

  expect(current.owned).toBe(true);
});

// Test 35: Ownership changes during recovery

it("rejects recovery when ownership changes after reading the lock", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const originalUpdate =
    WorkerLockModel.updateOne.bind(WorkerLockModel);

  const spy = vi
    .spyOn(WorkerLockModel, "updateOne")
    .mockImplementationOnce((...args) => {
      return (async () => {
        await originalUpdate(
          { _id: WORKER_LOCK_ID },
          {
            $set: {
              ownerId: "replacement-worker",
              lockToken: "replacement-token",
            },
          }
        );

        return await originalUpdate(...args);
      })() as unknown as ReturnType<
        typeof WorkerLockModel.updateOne
      >;
    });

  try {
    const result = await recoverExpiredWorkerLock(
      {
        expectedWorkerId: ownership.workerId,
        confirmedStopped: true,
      },
      leaseExpiresAt
    );

    expect(result).toEqual({
      recovered: false,
      reason: "LOCK_CHANGED",
    });

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .select("+lockToken")
      .lean();

    expect(lock?.ownerId).toBe("replacement-worker");
    expect(lock?.lockToken).toBe("replacement-token");
  } finally {
    spy.mockRestore();
  }
});

// Test 36: Lease changes during recovery

it("rejects recovery when the lease changes after reading the lock", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const extendedLease = new Date(
    leaseExpiresAt.getTime() + 60_000
  );

  const originalUpdate =
    WorkerLockModel.updateOne.bind(WorkerLockModel);

  const spy = vi
    .spyOn(WorkerLockModel, "updateOne")
    .mockImplementationOnce((...args) => {
      return (async () => {
        await originalUpdate(
          { _id: WORKER_LOCK_ID },
          {
            $set: {
              leaseExpiresAt: extendedLease,
            },
          }
        );

        return await originalUpdate(...args);
      })() as unknown as ReturnType<
        typeof WorkerLockModel.updateOne
      >;
    });

  try {
    const result = await recoverExpiredWorkerLock(
      {
        expectedWorkerId: ownership.workerId,
        confirmedStopped: true,
      },
      leaseExpiresAt
    );

    expect(result).toEqual({
      recovered: false,
      reason: "LOCK_CHANGED",
    });

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .lean();

    expect(lock?.ownerId).toBe(ownership.workerId);
    expect(lock?.leaseExpiresAt).toEqual(extendedLease);
  } finally {
    spy.mockRestore();
  }
});

// Test 37: Database operation failure

it("propagates database failures without reporting successful recovery", async () => {
  const { ownership, leaseExpiresAt } =
    await createOwnership();

  const spy = vi
    .spyOn(WorkerLockModel, "updateOne")
    .mockImplementationOnce(() => {
      throw new Error("Simulated database failure");
    });

  try {
    await expect(
      recoverExpiredWorkerLock(
        {
          expectedWorkerId: ownership.workerId,
          confirmedStopped: true,
        },
        leaseExpiresAt
      )
    ).rejects.toThrow("Simulated database failure");

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .select("+lockToken")
      .lean();

    expect(lock?.ownerId).toBe(ownership.workerId);
    expect(lock?.lockToken).toBe(ownership.lockToken);
  } finally {
    spy.mockRestore();
  }
});
// Test 38: Successful release with retry utility

it("releases real database ownership through the retry utility", async () => {
  const { ownership } =
    await createOwnership();

  const result =
    await releaseWorkerLockWithRetry(ownership);

  expect(result.released).toBe(true);

  const lock = await WorkerLockModel
    .findById(WORKER_LOCK_ID)
    .select("+lockToken")
    .lean();

  expect(lock).not.toBeNull();
  expect(lock?.ownerId).toBeNull();
  expect(lock?.lockToken).toBeNull();
  expect(lock?.acquiredAt).toBeNull();
  expect(lock?.heartbeatAt).toBeNull();
  expect(lock?.leaseExpiresAt).toBeNull();
});

// Test 39: Temporary failure before database write

it("retries release after a temporary database failure", async () => {
  const { ownership } =
    await createOwnership();

  const error = new Error(
    "Simulated network failure"
  );

  error.name = "MongoNetworkError";

  const spy = vi
    .spyOn(WorkerLockModel, "updateOne")
    .mockImplementationOnce(() => {
      throw error;
    });

  try {
    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(true);

    expect(spy).toHaveBeenCalledTimes(2);

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .select("+lockToken")
      .lean();

    expect(lock?.ownerId).toBeNull();
    expect(lock?.lockToken).toBeNull();
  } finally {
    spy.mockRestore();
  }
});

// Test 40: Successful write with lost acknowledgement

it("recognizes a real release when its acknowledgement is lost", async () => {
  const { ownership } =
    await createOwnership();

  const originalUpdate =
    WorkerLockModel.updateOne.bind(
      WorkerLockModel
    );

  const error = new Error(
    "Simulated lost acknowledgement"
  );

  error.name = "MongoNetworkError";

  const spy = vi
    .spyOn(WorkerLockModel, "updateOne")
    .mockImplementationOnce((...args) => {
      return (async () => {
        // Perform the actual database update.

        await originalUpdate(...args);

        // Simulate losing the response.

        throw error;
      })() as unknown as ReturnType<
        typeof WorkerLockModel.updateOne
      >;
    });

  try {
    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(true);

    // No unnecessary second write.

    expect(spy).toHaveBeenCalledTimes(1);

    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .select("+lockToken")
      .lean();

    expect(lock?.ownerId).toBeNull();
    expect(lock?.lockToken).toBeNull();
  } finally {
    spy.mockRestore();
  }
});

// Test 41: Protect replacement ownership

it("does not release a replacement worker's ownership", async () => {
  const first = await createOwnership();

  await releaseWorkerLock(first.ownership);

  const second = await createOwnership(
    "replacement-worker"
  );

  const result =
    await releaseWorkerLockWithRetry(
      first.ownership
    );

  expect(result.released).toBe(false);

  const lock = await WorkerLockModel
    .findById(WORKER_LOCK_ID)
    .select("+lockToken")
    .lean();

  expect(lock?.ownerId).toBe(
    second.ownership.workerId
  );

  expect(lock?.lockToken).toBe(
    second.ownership.lockToken
  );
});

// Test 42: Protect replacement token

it("does not release a new token for the same worker ID", async () => {
  const first = await createOwnership();

  await releaseWorkerLock(first.ownership);

  const second = await createOwnership(
    first.ownership.workerId
  );

  const result =
    await releaseWorkerLockWithRetry(
      first.ownership
    );

  expect(result.released).toBe(false);

  const lock = await WorkerLockModel
    .findById(WORKER_LOCK_ID)
    .select("+lockToken")
    .lean();

  expect(lock?.ownerId).toBe(
    second.ownership.workerId
  );

  expect(lock?.lockToken).toBe(
    second.ownership.lockToken
  );

  expect(lock?.lockToken).not.toBe(
    first.ownership.lockToken
  );
});
});