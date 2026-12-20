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
  MonitorModel,
} from "../../models/monitor";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  prepareCheckExecution,
  startCheckExecution,
} from "../../lib/monitoring/execution";

import {
  claimNextCheck,
} from "../../lib/monitoring/claim";

import {
  encrypt,
} from "../../lib/security/encryption";

import {
  CHECK_LEASE_DURATION_MS,
} from "../../lib/monitoring/constants";

const TEST_DATABASE = "tracepoint_integration_test";

const now = new Date();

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
// Test fixtures
// ==========================================

type TestMonitorOptions = {
  status?: "ACTIVE" | "PAUSED" | "DELETING";
  configVersion?: number;
  method?: "GET" | "POST";
  encryptedHeaders?: string;
  encryptedBody?: string;
};

async function createClaimedCheck(
  options: TestMonitorOptions = {}
) {
  const monitor = await MonitorModel.create({
    ownerId,
    name: "Execution Test API",
    url: "https://example.com/health",
    method: "GET",
    expectedStatuses: [200],
    status: "ACTIVE",
    configVersion: 1,
    nextCheckAt: now,
    ...options,
  });

  await ScheduledCheckModel.create({
    monitorId: monitor._id,
    scheduledAt: now,
    configVersion: monitor.configVersion,
    state: "PENDING",
  });

  const claimed = await claimNextCheck(
    "worker-01",
    now
  );

  if (!claimed || !claimed.claimToken) {
    throw new Error(
      "Failed to create test reservation"
    );
  }

  return {
    monitor,
    claimed,

    input: {
      checkId: claimed._id,
      workerId: "worker-01",
      claimToken: claimed.claimToken,
    },
  };
}

// ==========================================
// Execution preparation tests
// ==========================================

describe("Execution preparation", () => {

  // Test 1: Valid preparation

  it("prepares a valid claimed check", async () => {
    const { monitor, input } =
      await createClaimedCheck();

    const result =
      await prepareCheckExecution(input, now);

    expect(result.ready).toBe(true);

    if (!result.ready) {
      throw new Error("Preparation failed");
    }

    expect(result.monitorId.toString())
      .toBe(monitor._id.toString());

    expect(result.configVersion).toBe(1);

    expect(result.request.url)
      .toBe("https://example.com/health");

    expect(result.request.method).toBe("GET");

    expect(result.request.expectedStatuses)
      .toEqual([200]);

    const persisted =
      await ScheduledCheckModel
        .findById(input.checkId)
        .lean();

    expect(persisted?.state).toBe("CLAIMED");
    expect(persisted?.startedAt).toBeNull();
  });

  // Test 2: Encrypted configuration

  it("decrypts request headers and body", async () => {
    const headers = {
      Authorization: "Bearer fictional-test-token",
    };

    const body = {
      message: "Integration test",
    };

    const { input } = await createClaimedCheck({
      method: "POST",

      encryptedHeaders: encrypt(
        JSON.stringify(headers)
      ),

      encryptedBody: encrypt(
        JSON.stringify(body)
      ),
    });

    const result =
      await prepareCheckExecution(input, now);

    expect(result.ready).toBe(true);

    if (!result.ready) {
      throw new Error("Preparation failed");
    }

    expect(result.request.headers)
      .toEqual(headers);

    expect(result.request.body)
      .toEqual(body);
  });

  // Test 3: Incorrect worker

  it("rejects an incorrect worker ID", async () => {
    const { input } = await createClaimedCheck();

    const result = await prepareCheckExecution(
      {
        ...input,
        workerId: "worker-incorrect",
      },
      now
    );

    expect(result).toEqual({
      ready: false,
      reason: "INVALID_CLAIM",
    });
  });

  // Test 4: Incorrect token

  it("rejects an incorrect claim token", async () => {
    const { input } = await createClaimedCheck();

    const result = await prepareCheckExecution(
      {
        ...input,
        claimToken: "incorrect-token",
      },
      now
    );

    expect(result).toEqual({
      ready: false,
      reason: "INVALID_CLAIM",
    });
  });

  // Test 5: Expired lease

  it("rejects an expired lease", async () => {
    const { input } = await createClaimedCheck();

    const expiredTime = new Date(
      now.getTime() + CHECK_LEASE_DURATION_MS
    );

    const result = await prepareCheckExecution(
      input,
      expiredTime
    );

    expect(result).toEqual({
      ready: false,
      reason: "INVALID_CLAIM",
    });
  });

  // Test 6: Paused monitor

  it("rejects a paused monitor", async () => {
    const { monitor, input } =
      await createClaimedCheck();

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $set: {
          status: "PAUSED",
          nextCheckAt: null,
        },
      }
    );

    const result =
      await prepareCheckExecution(input, now);

    expect(result).toEqual({
      ready: false,
      reason: "MONITOR_NOT_ACTIVE",
    });
  });

  // Test 7: Deleted monitor

  it("rejects a missing monitor", async () => {
    const { monitor, input } =
      await createClaimedCheck();

    await MonitorModel.deleteOne({
      _id: monitor._id,
    });

    const result =
      await prepareCheckExecution(input, now);

    expect(result).toEqual({
      ready: false,
      reason: "MONITOR_NOT_FOUND",
    });
  });

  // Test 8: Configuration version mismatch

  it("rejects a changed configuration version", async () => {
    const { monitor, input } =
      await createClaimedCheck();

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $inc: {
          configVersion: 1,
        },
      }
    );

    const result =
      await prepareCheckExecution(input, now);

    expect(result).toEqual({
      ready: false,
      reason: "CONFIG_VERSION_MISMATCH",
    });
  });
});

// ==========================================
// Atomic execution transition tests
// ==========================================

describe("Atomic execution transition", () => {

  // Test 9: Valid transition

  it("transitions a valid claim to running", async () => {
    const { input } = await createClaimedCheck();

    const startTime = new Date(
      now.getTime() + 5000
    );

    const result =
      await startCheckExecution(input, startTime);

    expect(result.started).toBe(true);

    if (!result.started) {
      throw new Error("Execution start failed");
    }

    expect(result.startedAt).toEqual(startTime);

    expect(result.leaseExpiresAt).toEqual(
      new Date(
        startTime.getTime() +
          CHECK_LEASE_DURATION_MS
      )
    );

    const persisted =
      await ScheduledCheckModel
        .findById(input.checkId)
        .lean();

    expect(persisted?.state).toBe("RUNNING");
    expect(persisted?.startedAt).toEqual(startTime);

    expect(persisted?.claimToken)
      .toBe(input.claimToken);

    expect(persisted?.completedAt).toBeNull();
    expect(persisted?.expiresAt).toBeNull();
  });

  // Test 10: Concurrent execution attempts

  it("allows only one concurrent running transition", async () => {
    const { input } = await createClaimedCheck();

    const results = await Promise.all([
      startCheckExecution(input, now),
      startCheckExecution(input, now),
      startCheckExecution(input, now),
      startCheckExecution(input, now),
      startCheckExecution(input, now),
    ]);

    const successful = results.filter(
      (result) => result.started
    );

    expect(successful).toHaveLength(1);

    const persisted =
      await ScheduledCheckModel
        .findById(input.checkId)
        .lean();

    expect(persisted?.state).toBe("RUNNING");
  });

  // Test 11: Pause after preparation

  it("rejects execution when paused after preparation", async () => {
    const { monitor, input } =
      await createClaimedCheck();

    const prepared =
      await prepareCheckExecution(input, now);

    expect(prepared.ready).toBe(true);

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $set: {
          status: "PAUSED",
          nextCheckAt: null,
        },
      }
    );

    const result =
      await startCheckExecution(input, now);

    expect(result).toEqual({
      started: false,
      reason: "MONITOR_NOT_ELIGIBLE",
    });

    const persisted =
      await ScheduledCheckModel
        .findById(input.checkId)
        .lean();

    expect(persisted?.state).toBe("CLAIMED");
    expect(persisted?.startedAt).toBeNull();
  });

  // Test 12: Configuration changed after preparation

  it("rejects execution when configuration changes after preparation", async () => {
    const { monitor, input } =
      await createClaimedCheck();

    const prepared =
      await prepareCheckExecution(input, now);

    expect(prepared.ready).toBe(true);

    await MonitorModel.updateOne(
      { _id: monitor._id },
      {
        $inc: {
          configVersion: 1,
        },
      }
    );

    const result =
      await startCheckExecution(input, now);

    expect(result).toEqual({
      started: false,
      reason: "MONITOR_NOT_ELIGIBLE",
    });

    const persisted =
      await ScheduledCheckModel
        .findById(input.checkId)
        .lean();

    expect(persisted?.state).toBe("CLAIMED");
    expect(persisted?.startedAt).toBeNull();
  });
});