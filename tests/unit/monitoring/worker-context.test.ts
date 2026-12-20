import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  assertWorkerOwnership,
  assertWorkerDispatchAllowed,
  type WorkerExecutionContext,
} from "../../../lib/monitoring/worker-context";

import {
  verifyWorkerLock,
} from "../../../lib/monitoring/worker-lock";

import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";

import {
  REQUEST_TIMEOUT_MS,
  DISPATCH_SAFETY_MARGIN_MS,
} from "../../../lib/monitoring/constants";

vi.mock(
  "../../../lib/monitoring/worker-lock"
);

const mockVerify = vi.mocked(
  verifyWorkerLock
);

const now = new Date(
  "2026-01-01T10:00:00.000Z"
);

const requiredLeaseMs =
  REQUEST_TIMEOUT_MS +
  DISPATCH_SAFETY_MARGIN_MS;

let controller: AbortController;

let context: WorkerExecutionContext;

beforeEach(() => {
  vi.resetAllMocks();

  vi.useFakeTimers();
  vi.setSystemTime(now);

  controller = new AbortController();

  context = {
    workerId: "context-worker",
    lockToken: "test-lock-token",
    signal: controller.signal,
  };

  mockVerify.mockResolvedValue({
    owned: true,

    leaseExpiresAt: new Date(
      now.getTime() + 60000
    ),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Worker execution context", () => {

  // Test 1

  it("allows a worker with valid ownership", async () => {
    await expect(
      assertWorkerOwnership(context)
    ).resolves.toBeUndefined();

    expect(mockVerify).toHaveBeenCalledWith({
      workerId: context.workerId,
      lockToken: context.lockToken,
    });
  });

  // Test 2

  it("rejects a worker without ownership", async () => {
    mockVerify.mockResolvedValue({
      owned: false,
    });

    await expect(
      assertWorkerOwnership(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );
  });

  // Test 3

  it("does not query MongoDB when already cancelled", async () => {
    controller.abort();

    await expect(
      assertWorkerOwnership(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(mockVerify)
      .not.toHaveBeenCalled();
  });

  // Test 4

  it("detects cancellation during ownership verification", async () => {
    mockVerify.mockImplementation(
      async () => {
        controller.abort();

        return {
          owned: true,
          leaseExpiresAt: new Date(
            now.getTime() + 60000
          ),
        };
      }
    );

    await expect(
      assertWorkerOwnership(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );
  });

  // Test 5

  it("rejects ownership that has expired", async () => {
    mockVerify.mockResolvedValue({
      owned: true,
      leaseExpiresAt: now,
    });

    await expect(
      assertWorkerOwnership(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );
  });

  // Test 6

  it("allows dispatch with sufficient remaining lease", async () => {
    await expect(
      assertWorkerDispatchAllowed(context)
    ).resolves.toBeUndefined();
  });

  // Test 7

  it("allows dispatch at the exact lease boundary", async () => {
    mockVerify.mockResolvedValue({
      owned: true,

      leaseExpiresAt: new Date(
        now.getTime() + requiredLeaseMs
      ),
    });

    await expect(
      assertWorkerDispatchAllowed(context)
    ).resolves.toBeUndefined();
  });

  // Test 8

  it("rejects dispatch below the required lease", async () => {
    mockVerify.mockResolvedValue({
      owned: true,

      leaseExpiresAt: new Date(
        now.getTime() +
          requiredLeaseMs - 1
      ),
    });

    await expect(
      assertWorkerDispatchAllowed(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );
  });

  // Test 9

  it("accounts for time spent verifying ownership", async () => {
    mockVerify.mockImplementation(
      async () => {
        vi.setSystemTime(
          new Date(now.getTime() + 2000)
        );

        return {
          owned: true,

          leaseExpiresAt: new Date(
            now.getTime() + 16000
          ),
        };
      }
    );

    await expect(
      assertWorkerDispatchAllowed(context)
    ).rejects.toThrow(
      MonitoringCancelledError
    );
  });

  // Test 10

  it("propagates database verification errors", async () => {
    mockVerify.mockRejectedValue(
      new Error("Database unavailable")
    );

    await expect(
      assertWorkerOwnership(context)
    ).rejects.toThrow(
      "Database unavailable"
    );
  });

  // Test 11

  it("rejects an invalid minimum lease duration", async () => {
    await expect(
      assertWorkerOwnership(context, -1)
    ).rejects.toThrow(
      "Invalid minimum remaining lease"
    );

    expect(mockVerify)
      .not.toHaveBeenCalled();
  });
});