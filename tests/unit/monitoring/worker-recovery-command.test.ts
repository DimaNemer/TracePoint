import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

import mongoose from "mongoose";

import { connectDatabase } from "../../../lib/database/connection";

import {
  recoverExpiredWorkerLock,
} from "../../../lib/monitoring/worker-lock";

import {
  runWorkerRecoveryCommand,
} from "../../../lib/monitoring/worker-recovery-command";

vi.mock("mongoose", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("mongoose")>();

  return {
    ...actual,
    default: {
      ...actual.default,
      connection: {
        name: "tracepoint_test",
      },
      disconnect: vi.fn(),
    },
  };
});

vi.mock("../../../lib/database/connection", () => ({
  connectDatabase: vi.fn(),
}));

vi.mock("../../../lib/monitoring/worker-lock", () => ({
  recoverExpiredWorkerLock: vi.fn(),
}));

const mockConnect = vi.mocked(connectDatabase);

const mockRecover = vi.mocked(
  recoverExpiredWorkerLock
);

const mockDisconnect = vi.mocked(
  mongoose.disconnect
);

const workerId = "test-worker";

const validArgs = [
  workerId,
  "--confirm-stopped",
];

describe("Worker recovery command", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.spyOn(console, "log")
      .mockImplementation(() => {});

    vi.spyOn(console, "error")
      .mockImplementation(() => {});

    mockConnect.mockResolvedValue(mongoose);

    mockDisconnect.mockResolvedValue(undefined);

    mockRecover.mockResolvedValue({
      recovered: true,
      previousWorkerId: workerId,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
  // Tests 1–5: Invalid arguments

it.each([
  {
    name: "missing arguments",
    args: [],
  },
  {
    name: "missing confirmation flag",
    args: [workerId],
  },
  {
    name: "empty worker ID",
    args: ["", "--confirm-stopped"],
  },
  {
    name: "incorrect confirmation flag",
    args: [workerId, "--confirm"],
  },
  {
    name: "extra arguments",
    args: [
      workerId,
      "--confirm-stopped",
      "extra",
    ],
  },
])("rejects $name", async ({ args }) => {
  const exitCode =
    await runWorkerRecoveryCommand(args);

  expect(exitCode).toBe(1);

  expect(mockConnect).not.toHaveBeenCalled();

  expect(mockRecover).not.toHaveBeenCalled();

  expect(mockDisconnect).not.toHaveBeenCalled();

  expect(console.error).toHaveBeenCalledWith(
    expect.stringContaining("Usage:")
  );
});

// Test 6: Successful recovery

it("recovers the requested worker lock", async () => {
  const exitCode =
    await runWorkerRecoveryCommand(validArgs);

  expect(exitCode).toBe(0);

  expect(mockConnect).toHaveBeenCalledTimes(1);

  expect(mockRecover).toHaveBeenCalledWith({
    expectedWorkerId: workerId,
    confirmedStopped: true,
  });

  expect(mockDisconnect).toHaveBeenCalledTimes(1);

  expect(console.log).toHaveBeenCalledWith(
    "[worker-recovery] Lock recovered",
    {
      previousWorkerId: workerId,
    }
  );
});

// Test 7: Recovery rejected

it("reports rejected recovery", async () => {
  mockRecover.mockResolvedValue({
    recovered: false,
    reason: "LEASE_ACTIVE",
  });

  const exitCode =
    await runWorkerRecoveryCommand(validArgs);

  expect(exitCode).toBe(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);

  expect(console.error).toHaveBeenCalledWith(
    "[worker-recovery] Recovery rejected",
    {
      reason: "LEASE_ACTIVE",
    }
  );
});

// Test 8: Database connection failure

it("handles database connection failure", async () => {
  mockConnect.mockRejectedValue(
    new Error("Connection failed")
  );

  const exitCode =
    await runWorkerRecoveryCommand(validArgs);

  expect(exitCode).toBe(1);

  expect(mockRecover).not.toHaveBeenCalled();

  expect(mockDisconnect).toHaveBeenCalledTimes(1);

  expect(console.error).toHaveBeenCalledWith(
    "[worker-recovery] Recovery failed",
    {
      errorName: "Error",
    }
  );
});

// Test 9: Recovery operation failure

it("handles recovery operation failure", async () => {
  mockRecover.mockRejectedValue(
    new Error("Recovery failed")
  );

  const exitCode =
    await runWorkerRecoveryCommand(validArgs);

  expect(exitCode).toBe(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);

  expect(console.error).toHaveBeenCalledWith(
    "[worker-recovery] Recovery failed",
    {
      errorName: "Error",
    }
  );
});

// Test 10: Database disconnection failure

it("reports database disconnection failure", async () => {
  mockDisconnect.mockRejectedValue(
    new Error("Disconnection failed")
  );

  const exitCode =
    await runWorkerRecoveryCommand(validArgs);

  expect(exitCode).toBe(1);

  expect(mockRecover).toHaveBeenCalledTimes(1);

  expect(console.error).toHaveBeenCalledWith(
    "[worker-recovery] Disconnection failed",
    {
      errorName: "Error",
    }
  );
});

// Test 11: Correct execution order

it("connects, recovers and disconnects in order", async () => {
  const operations: string[] = [];

  mockConnect.mockImplementation(async () => {
    operations.push("connect");

    return mongoose;
  });

  mockRecover.mockImplementation(async () => {
    operations.push("recover");

    return {
      recovered: true,
      previousWorkerId: workerId,
    };
  });

  mockDisconnect.mockImplementation(async () => {
    operations.push("disconnect");
  });

  const exitCode =
    await runWorkerRecoveryCommand(validArgs);

  expect(exitCode).toBe(0);

  expect(operations).toEqual([
    "connect",
    "recover",
    "disconnect",
  ]);
});
});