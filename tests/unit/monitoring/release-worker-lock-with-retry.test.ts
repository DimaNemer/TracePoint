import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

import {
  WorkerLockModel,
} from "../../../models/worker-lock";

import {
  releaseWorkerLock,
} from "../../../lib/monitoring/worker-lock";

import {
  releaseWorkerLockWithRetry,
} from "../../../lib/monitoring/release-worker-lock-with-retry";

import {
  WORKER_LOCK_ID,
} from "../../../lib/monitoring/constants";

vi.mock("../../../lib/monitoring/worker-lock", () => ({
  releaseWorkerLock: vi.fn(),
}));

vi.mock("../../../models/worker-lock", () => ({
  WorkerLockModel: {
    findById: vi.fn(),
  },
}));

vi.mock("../../../lib/utils/exponential-backoff", () => ({
  calculateBackoffDelay: vi.fn(() => 1),
}));

const mockRelease = vi.mocked(releaseWorkerLock);

const mockFindById = vi.mocked(
  WorkerLockModel.findById
);

const mockExec = vi.fn();

const mockLean = vi.fn();

const mockRead = vi.fn();

const mockSelect = vi.fn();

const ownership = {
  workerId: "worker-01",
  lockToken: "token-01",
};

const now = new Date();

const ownedLock = {
  ownerId: ownership.workerId,
  lockToken: ownership.lockToken,
  acquiredAt: now,
  heartbeatAt: now,
  leaseExpiresAt: new Date(now.getTime() + 60000),
};

const releasedLock = {
  ownerId: null,
  lockToken: null,
  acquiredAt: null,
  heartbeatAt: null,
  leaseExpiresAt: null,
};

function createNetworkError(): Error {
  const error = new Error("Database unavailable");

  error.name = "MongoNetworkError";

  return error;
}

beforeEach(() => {
  vi.resetAllMocks();

  mockRelease.mockResolvedValue({
    released: true,
  });

  mockExec.mockResolvedValue(ownedLock);

  mockLean.mockReturnValue({
    exec: mockExec,
  });

  mockRead.mockReturnValue({
    lean: mockLean,
  });

  mockSelect.mockReturnValue({
    read: mockRead,
  });

  mockFindById.mockImplementation(
    () =>
      ({
        select: mockSelect,
      }) as unknown as ReturnType<
        typeof WorkerLockModel.findById
      >
  );

  vi.spyOn(console, "warn")
    .mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Worker lock release retries", () => {
  // Test 1

  it("releases successfully without retrying", async () => {
    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(true);

    expect(mockRelease).toHaveBeenCalledTimes(1);

    expect(mockFindById).not.toHaveBeenCalled();
  });

  // Test 2

  it("verifies ownership before retrying", async () => {
    mockRelease.mockRejectedValueOnce(
      createNetworkError()
    );

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(true);

    expect(mockRelease).toHaveBeenCalledTimes(2);

    expect(mockFindById).toHaveBeenCalledWith(
      WORKER_LOCK_ID
    );

    expect(mockRead).toHaveBeenCalledWith("primary");

    expect(
      mockExec.mock.invocationCallOrder[0]
    ).toBeLessThan(
      mockRelease.mock.invocationCallOrder[1]
    );
  });

  // Test 3

  it("recognizes a release that succeeded without confirmation", async () => {
    mockRelease.mockRejectedValueOnce(
      createNetworkError()
    );

    mockExec.mockResolvedValue(releasedLock);

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(true);

    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  // Test 4

  it("recovers after two temporary failures", async () => {
    mockRelease
      .mockRejectedValueOnce(createNetworkError())
      .mockRejectedValueOnce(createNetworkError());

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(true);

    expect(mockRelease).toHaveBeenCalledTimes(3);

    expect(mockFindById).toHaveBeenCalledTimes(2);
  });

  // Test 5

  it("stops after the maximum attempts", async () => {
    const error = createNetworkError();

    mockRelease.mockRejectedValue(error);

    await expect(
      releaseWorkerLockWithRetry(ownership)
    ).rejects.toBe(error);

    expect(mockRelease).toHaveBeenCalledTimes(3);
  });

  // Test 6

  it("does not retry permanent errors", async () => {
    const error = Object.assign(
      new Error("Authentication failed"),
      { code: 18 }
    );

    mockRelease.mockRejectedValue(error);

    await expect(
      releaseWorkerLockWithRetry(ownership)
    ).rejects.toBe(error);

    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  // Test 7

  it("does not retry unknown errors", async () => {
    const error = new Error("Unexpected failure");

    mockRelease.mockRejectedValue(error);

    await expect(
      releaseWorkerLockWithRetry(ownership)
    ).rejects.toBe(error);

    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  // Test 8

  it("preserves another worker's ownership", async () => {
    mockRelease.mockRejectedValueOnce(
      createNetworkError()
    );

    mockExec.mockResolvedValue({
      ...ownedLock,
      ownerId: "worker-02",
      lockToken: "token-02",
    });

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(false);

    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  // Test 9

  it("preserves a new token for the same worker ID", async () => {
    mockRelease.mockRejectedValueOnce(
      createNetworkError()
    );

    mockExec.mockResolvedValue({
      ...ownedLock,
      lockToken: "replacement-token",
    });

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(false);

    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  // Test 10

  it("rejects a missing lock document", async () => {
    mockRelease.mockResolvedValue({
      released: false,
    });

    mockExec.mockResolvedValue(null);

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(false);
  });

  // Test 11

  it("rejects inconsistent lock state", async () => {
    mockRelease.mockResolvedValue({
      released: false,
    });

    mockExec.mockResolvedValue({
      ...releasedLock,
      lockToken: "unexpected-token",
    });

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(false);
  });

  // Test 12

  it("recognizes an already released lock", async () => {
    mockRelease.mockResolvedValue({
      released: false,
    });

    mockExec.mockResolvedValue(releasedLock);

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(true);
  });

  // Test 13

  it("reports unsuccessful release when ownership remains", async () => {
    mockRelease.mockResolvedValue({
      released: false,
    });

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(false);

    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  // Test 14

  it("does not repeat a write when verification fails", async () => {
    mockRelease.mockRejectedValueOnce(
      createNetworkError()
    );

    mockExec.mockRejectedValue(
      createNetworkError()
    );

    await expect(
      releaseWorkerLockWithRetry(ownership)
    ).rejects.toThrow();

    expect(mockRelease).toHaveBeenCalledTimes(1);

   expect(mockExec).toHaveBeenCalledTimes(3);
  });

  // Test 15

  it("retries verification after a temporary read failure", async () => {
    mockRelease.mockRejectedValueOnce(
      createNetworkError()
    );

    mockExec.mockRejectedValueOnce(
      createNetworkError()
    );

    const result =
      await releaseWorkerLockWithRetry(ownership);

    expect(result.released).toBe(true);

    expect(mockRelease).toHaveBeenCalledTimes(2);

    expect(mockExec).toHaveBeenCalledTimes(2);
  });

  // Tests 16 and 17

  it.each([
    { workerId: "", lockToken: "token" },
    { workerId: "worker", lockToken: "" },
  ])("rejects invalid ownership", async (invalid) => {
    await expect(
      releaseWorkerLockWithRetry(invalid)
    ).rejects.toThrow("Invalid worker ownership");

    expect(mockRelease).not.toHaveBeenCalled();
  });
  // Test 18

it("recognizes a successful release after the final uncertain attempt", async () => {
  mockRelease.mockRejectedValue(
    createNetworkError()
  );

  mockExec
    .mockResolvedValueOnce(ownedLock)
    .mockResolvedValueOnce(ownedLock)
    .mockResolvedValueOnce(releasedLock);

  const result =
    await releaseWorkerLockWithRetry(ownership);

  expect(result.released).toBe(true);

  expect(mockRelease).toHaveBeenCalledTimes(3);

  expect(mockExec).toHaveBeenCalledTimes(3);
});

// Test 19

it("does not report successful cleanup when final verification fails", async () => {
  mockRelease.mockRejectedValue(
    createNetworkError()
  );

  mockExec
    .mockResolvedValueOnce(ownedLock)
    .mockResolvedValueOnce(ownedLock)
    .mockRejectedValueOnce(
      createNetworkError()
    );

  await expect(
    releaseWorkerLockWithRetry(ownership)
  ).rejects.toThrow();

  expect(mockRelease).toHaveBeenCalledTimes(3);

  expect(mockExec).toHaveBeenCalledTimes(3);
});
});