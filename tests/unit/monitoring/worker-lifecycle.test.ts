import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import mongoose from "mongoose";

import { connectDatabaseWithRetry } from "../../../lib/database/connect-with-retry";

import {
  runWorkerSupervisor,
} from "../../../lib/monitoring/worker-supervisor";

import {
  runWorkerLifecycle,
} from "../../../lib/monitoring/worker-lifecycle";
import {
  abortableDelay,
} from "../../../lib/monitoring/abortable-delay";

import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";

import {
  MAX_WORKER_RESTARTS,
} from "../../../lib/monitoring/worker-restart-policy";

vi.mock("../../../lib/database/connect-with-retry", () => ({
  connectDatabaseWithRetry: vi.fn(),
}));
vi.mock("../../../lib/monitoring/worker-supervisor", () => ({
  runWorkerSupervisor: vi.fn(),
}));
vi.mock(
  "../../../lib/monitoring/abortable-delay",
  () => ({
    abortableDelay: vi.fn(),
  })
);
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

const mockConnect = vi.mocked(connectDatabaseWithRetry);

const mockSupervisor = vi.mocked(runWorkerSupervisor);

const mockDisconnect = vi.mocked(mongoose.disconnect);
const mockDelay = vi.mocked(abortableDelay);
function createSupervisorResult(
  reason: Awaited<
    ReturnType<typeof runWorkerSupervisor>
  >["reason"] = "SHUTDOWN_REQUESTED"
): Awaited<ReturnType<typeof runWorkerSupervisor>> {
  return {
    workerId: "test-worker",
    reason,
    completedCycles: 2,
    lockAcquired: true,
    lockReleased: true,
  };
}
function createTransientFailure() {
  return {
    ...createSupervisorResult("WORKER_FAILURE"),
    failureCategory: "TRANSIENT" as const,
  };
}
function captureShutdownHandlers() {
  const existingSIGINT = process.listeners("SIGINT");
  const existingSIGTERM = process.listeners("SIGTERM");

  return {
    trigger(signal: "SIGINT" | "SIGTERM") {
      const existing =
        signal === "SIGINT"
          ? existingSIGINT
          : existingSIGTERM;

      const handler = process
        .listeners(signal)
        .find((listener) => !existing.includes(listener));

      if (!handler) {
        throw new Error("Worker shutdown handler not found");
      }

      handler(signal);
    },
  };
}
describe("Worker lifecycle", () => {
beforeEach(() => {
  vi.resetAllMocks();

  vi.spyOn(console, "log")
    .mockImplementation(() => {});

  vi.spyOn(console, "error")
    .mockImplementation(() => {});

  vi.spyOn(console, "warn")
    .mockImplementation(() => {});

  mockConnect.mockResolvedValue(mongoose);

  mockDisconnect.mockResolvedValue(undefined);

  mockDelay.mockResolvedValue(undefined);

  mockSupervisor.mockResolvedValue(
    createSupervisorResult()
  );
});

  afterEach(() => {
    vi.restoreAllMocks();
  });

 it("connects, runs the supervisor and disconnects", async () => {
  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(0);

  expect(mockConnect).toHaveBeenCalledTimes(1);

  expect(mockSupervisor).toHaveBeenCalledTimes(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

it("executes lifecycle operations in the correct order", async () => {
  const operations: string[] = [];

  mockConnect.mockImplementation(async () => {
    operations.push("connect");

    return mongoose;
  });

  mockSupervisor.mockImplementation(async () => {
    operations.push("supervisor");

    return createSupervisorResult();
  });

  mockDisconnect.mockImplementation(async () => {
    operations.push("disconnect");
  });

  await runWorkerLifecycle();

  expect(operations).toEqual([
    "connect",
    "supervisor",
    "disconnect",
  ]);
});

it("does not start the supervisor when connection fails", async () => {
  mockConnect.mockRejectedValue(
    new Error("Connection failed")
  );

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(1);

  expect(mockSupervisor).not.toHaveBeenCalled();

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

it("disconnects when the supervisor throws", async () => {
  mockSupervisor.mockRejectedValue(
    new Error("Supervisor failed")
  );

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

it.each([
  "OWNERSHIP_LOST",
  "CYCLE_STOPPED",
  "WORKER_FAILURE",
  "CLEANUP_FAILED",
] as const)(
  "returns a failure exit code for %s",
  async (reason) => {
    mockSupervisor.mockResolvedValue(
      createSupervisorResult(reason)
    );

    const exitCode = await runWorkerLifecycle();

    expect(exitCode).toBe(1);

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  }
);

it("returns a failure exit code when disconnection fails", async () => {
  mockDisconnect.mockRejectedValue(
    new Error("Disconnection failed")
  );

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(1);
});

it("passes an AbortSignal to the supervisor", async () => {
  mockSupervisor.mockImplementation(async (options) => {
    expect(options?.signal).toBeInstanceOf(AbortSignal);

    expect(options?.signal?.aborted).toBe(false);

    return createSupervisorResult();
  });

  expect(await runWorkerLifecycle()).toBe(0);
});

it("removes shutdown listeners after completion", async () => {
  const initialSIGINT = process.listenerCount("SIGINT");

  const initialSIGTERM = process.listenerCount("SIGTERM");

  await runWorkerLifecycle();

  expect(process.listenerCount("SIGINT")).toBe(
    initialSIGINT
  );

  expect(process.listenerCount("SIGTERM")).toBe(
    initialSIGTERM
  );
});

//test 13
it("removes shutdown listeners even when cleanup fails", async () => {
  const initialSIGINT = process.listenerCount("SIGINT");

  const initialSIGTERM = process.listenerCount("SIGTERM");

  mockDisconnect.mockRejectedValue(
    new Error("Cleanup failed")
  );

  expect(await runWorkerLifecycle()).toBe(1);

  expect(process.listenerCount("SIGINT")).toBe(
    initialSIGINT
  );

  expect(process.listenerCount("SIGTERM")).toBe(
    initialSIGTERM
  );
});

it.each(["SIGINT", "SIGTERM"] as const)(
  "does not start the supervisor when %s arrives during connection",
  async (signal) => {
    const shutdown = captureShutdownHandlers();

    mockConnect.mockImplementation(async () => {
      shutdown.trigger(signal);

      return mongoose;
    });

    const exitCode = await runWorkerLifecycle();

    expect(exitCode).toBe(0);

    expect(mockConnect).toHaveBeenCalledTimes(1);

    expect(mockSupervisor).not.toHaveBeenCalled();

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  }
);

//test 16
it("cancels the supervisor when shutdown is requested", async () => {
  const shutdown = captureShutdownHandlers();

  let receivedSignal: AbortSignal | undefined;

  let abortedBeforeReturn = false;

  mockSupervisor.mockImplementation(async (options) => {
    receivedSignal = options?.signal;

    shutdown.trigger("SIGINT");

    abortedBeforeReturn =
      receivedSignal?.aborted === true;

    return createSupervisorResult();
  });

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(0);

  expect(receivedSignal).toBeInstanceOf(AbortSignal);

  expect(abortedBeforeReturn).toBe(true);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

it("handles multiple shutdown signals only once", async () => {
  const shutdown = captureShutdownHandlers();

  mockSupervisor.mockImplementation(async () => {
    shutdown.trigger("SIGINT");
    shutdown.trigger("SIGTERM");
    shutdown.trigger("SIGINT");

    return createSupervisorResult();
  });

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(0);

  const shutdownLogs = vi
    .mocked(console.log)
    .mock.calls.filter(
      ([message]) =>
        message ===
        "[monitoring-worker] Shutdown requested"
    );

  expect(shutdownLogs).toHaveLength(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});



it("waits for the supervisor to finish before disconnecting", async () => {
  const shutdown = captureShutdownHandlers();

  let finishSupervisor!: () => void;

  const supervisorGate = new Promise<void>((resolve) => {
    finishSupervisor = resolve;
  });

  let supervisorSignal: AbortSignal | undefined;

  mockSupervisor.mockImplementation(async (options) => {
    supervisorSignal = options?.signal;

    await supervisorGate;

    return createSupervisorResult();
  });

  const lifecyclePromise = runWorkerLifecycle();

  try {
    await vi.waitFor(() => {
      expect(mockSupervisor).toHaveBeenCalledTimes(1);
    });

    shutdown.trigger("SIGTERM");

    expect(supervisorSignal?.aborted).toBe(true);

    await new Promise<void>((resolve) =>
      setImmediate(resolve)
    );

    expect(mockDisconnect).not.toHaveBeenCalled();
  } finally {
    finishSupervisor();

    await lifecyclePromise;
  }

  expect(await lifecyclePromise).toBe(0);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

//test 19
it("finishes cleanup when shutdown is requested during disconnection", async () => {
  const shutdown = captureShutdownHandlers();

  mockDisconnect.mockImplementation(async () => {
    shutdown.trigger("SIGINT");
    shutdown.trigger("SIGTERM");
  });

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(0);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

it("restarts after a transient failure with successful cleanup", async () => {
  mockSupervisor
    .mockResolvedValueOnce(
      createTransientFailure()
    )
    .mockResolvedValueOnce(
      createSupervisorResult()
    );

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(0);

  expect(mockSupervisor).toHaveBeenCalledTimes(2);

  expect(mockConnect).toHaveBeenCalledTimes(2);

  expect(mockDelay).toHaveBeenCalledTimes(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

//test 20
it("executes restart operations in the correct order", async () => {
  const operations: string[] = [];

  mockConnect.mockImplementation(async () => {
    operations.push("connect");

    return mongoose;
  });

  mockSupervisor
    .mockImplementationOnce(async () => {
      operations.push("supervisor-failed");

      return createTransientFailure();
    })
    .mockImplementationOnce(async () => {
      operations.push("supervisor-restarted");

      return createSupervisorResult();
    });

  mockDelay.mockImplementation(async () => {
    operations.push("backoff");
  });

  mockDisconnect.mockImplementation(async () => {
    operations.push("disconnect");
  });

  expect(await runWorkerLifecycle()).toBe(0);

  expect(operations).toEqual([
    "connect",
    "supervisor-failed",
    "backoff",
    "connect",
    "supervisor-restarted",
    "disconnect",
  ]);
});

//test 21
it("does not restart when lock release is unsuccessful", async () => {
  mockSupervisor.mockResolvedValue({
    ...createTransientFailure(),
    reason: "CLEANUP_FAILED",
    lockReleased: false,
  });

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(1);

  expect(mockSupervisor).toHaveBeenCalledTimes(1);

  expect(mockConnect).toHaveBeenCalledTimes(1);

  expect(mockDelay).not.toHaveBeenCalled();

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

it.each([
  "PERMANENT",
  "UNKNOWN",
] as const)(
  "does not restart after a %s failure",
  async (failureCategory) => {
    mockSupervisor.mockResolvedValue({
      ...createSupervisorResult("WORKER_FAILURE"),
      failureCategory,
    });

    const exitCode = await runWorkerLifecycle();

    expect(exitCode).toBe(1);

    expect(mockSupervisor).toHaveBeenCalledTimes(1);

    expect(mockDelay).not.toHaveBeenCalled();

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  }
);

//test24
it("stops after exhausting the maximum restart attempts", async () => {
  mockSupervisor.mockResolvedValue(
    createTransientFailure()
  );

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(1);

  expect(mockSupervisor).toHaveBeenCalledTimes(
    MAX_WORKER_RESTARTS + 1
  );

  expect(mockConnect).toHaveBeenCalledTimes(
    MAX_WORKER_RESTARTS + 1
  );

  expect(mockDelay).toHaveBeenCalledTimes(
    MAX_WORKER_RESTARTS
  );

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});
it("uses bounded exponential backoff between restarts", async () => {
  mockSupervisor.mockResolvedValue(
    createTransientFailure()
  );

  await runWorkerLifecycle();

  const expectedRanges = [
    [2500, 5000],
    [5000, 10000],
    [10000, 20000],
  ];

  expect(mockDelay).toHaveBeenCalledTimes(3);

  mockDelay.mock.calls.forEach(
    ([delayMs, signal], index) => {
      const [minimum, maximum] =
        expectedRanges[index];

      expect(delayMs).toBeGreaterThanOrEqual(
        minimum
      );

      expect(delayMs).toBeLessThanOrEqual(
        maximum
      );

      expect(signal).toBeInstanceOf(AbortSignal);
    }
  );
});
it("cancels a scheduled restart when shutdown is requested", async () => {
  const shutdown = captureShutdownHandlers();

  mockSupervisor.mockResolvedValueOnce(
    createTransientFailure()
  );

  mockDelay.mockImplementation(
    async (_delayMs, signal) => {
      shutdown.trigger("SIGINT");
expect(signal?.aborted).toBe(true);

      throw new MonitoringCancelledError();
    }
  );

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(0);

  expect(mockSupervisor).toHaveBeenCalledTimes(1);

  expect(mockConnect).toHaveBeenCalledTimes(1);

  expect(mockDelay).toHaveBeenCalledTimes(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});

it("does not restart monitoring when database reconnection fails", async () => {
  mockSupervisor.mockResolvedValueOnce(
    createTransientFailure()
  );

  mockConnect
    .mockResolvedValueOnce(mongoose)
    .mockRejectedValueOnce(
      new Error("Reconnection failed")
    );

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(1);

  expect(mockConnect).toHaveBeenCalledTimes(2);

  expect(mockSupervisor).toHaveBeenCalledTimes(1);

  expect(mockDelay).toHaveBeenCalledTimes(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});
it("cancels monitoring restart during database reconnection", async () => {
  const shutdown = captureShutdownHandlers();

  mockSupervisor.mockResolvedValueOnce(
    createTransientFailure()
  );

  mockConnect
    .mockResolvedValueOnce(mongoose)
    .mockImplementationOnce(async () => {
      shutdown.trigger("SIGTERM");

      throw new MonitoringCancelledError();
    });

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(0);

  expect(mockConnect).toHaveBeenCalledTimes(2);

  expect(mockSupervisor).toHaveBeenCalledTimes(1);

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});
it("exits gracefully when initial connection retries are cancelled", async () => {
  const shutdown = captureShutdownHandlers();

  mockConnect.mockImplementation(async () => {
    shutdown.trigger("SIGINT");

    throw new MonitoringCancelledError();
  });

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(0);

  expect(mockSupervisor).not.toHaveBeenCalled();

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});
it("reports cancellation errors as failures when shutdown was not requested", async () => {
  mockConnect.mockRejectedValue(
    new MonitoringCancelledError()
  );

  const exitCode = await runWorkerLifecycle();

  expect(exitCode).toBe(1);

  expect(mockSupervisor).not.toHaveBeenCalled();

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});
it("removes shutdown listeners after automatic restarts", async () => {
  const initialSIGINT =
    process.listenerCount("SIGINT");

  const initialSIGTERM =
    process.listenerCount("SIGTERM");

  mockSupervisor
    .mockResolvedValueOnce(
      createTransientFailure()
    )
    .mockResolvedValueOnce(
      createSupervisorResult()
    );

  expect(await runWorkerLifecycle()).toBe(0);

  expect(process.listenerCount("SIGINT")).toBe(
    initialSIGINT
  );

  expect(process.listenerCount("SIGTERM")).toBe(
    initialSIGTERM
  );

  expect(mockDisconnect).toHaveBeenCalledTimes(1);
});
});