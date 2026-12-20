import mongoose from "mongoose";

import {
  connectDatabaseWithRetry,
} from "../database/connect-with-retry";

import {
  MonitoringCancelledError,
} from "./cancellation";

import { runWorkerSupervisor } from "./worker-supervisor";
import {
  shouldRestartWorker,
} from "./worker-restart-policy";

import {
  calculateBackoffDelay,
} from "../utils/exponential-backoff";

import {
  abortableDelay,
} from "./abortable-delay";
export async function runWorkerLifecycle(): Promise<number> {
  const controller = new AbortController();

  let exitCode = 0;

  function requestShutdown(signal: string): void {
    if (controller.signal.aborted) {
      return;
    }

    console.log("[monitoring-worker] Shutdown requested", {
      signal,
    });

    controller.abort();
  }

  const handleSIGINT = () => requestShutdown("SIGINT");

  const handleSIGTERM = () => requestShutdown("SIGTERM");

  process.on("SIGINT", handleSIGINT);
  process.on("SIGTERM", handleSIGTERM);

  try {
    console.log("[monitoring-worker] Starting");

await connectDatabaseWithRetry({
  signal: controller.signal,
});

    console.log("[monitoring-worker] Database connected", {
      database: mongoose.connection.name,
    });

   let restartCount = 0;

while (!controller.signal.aborted) {
  const result = await runWorkerSupervisor({
    signal: controller.signal,
  });

  console.log("[monitoring-worker] Supervisor stopped", {
    workerId: result.workerId,
    reason: result.reason,
    completedCycles: result.completedCycles,
    lockAcquired: result.lockAcquired,
    lockReleased: result.lockReleased,
    failureCategory: result.failureCategory,
  });

  if (result.reason === "SHUTDOWN_REQUESTED") {
    break;
  }

  const canRestart = shouldRestartWorker({
    reason: result.reason,
    lockAcquired: result.lockAcquired,
    lockReleased: result.lockReleased,
    failureCategory: result.failureCategory,
    restartCount,
    signal: controller.signal,
  });

  if (!canRestart) {
    exitCode = 1;

    break;
  }

  const delayMs = calculateBackoffDelay(
    restartCount,
    {
      baseDelayMs: 5000,
      maxDelayMs: 30000,
    }
  );

  restartCount++;

  console.warn("[monitoring-worker] Restart scheduled", {
    restartCount,
    delayMs,
  });

  await abortableDelay(
    delayMs,
    controller.signal
  );

  await connectDatabaseWithRetry({
    signal: controller.signal,
  });
}
 } catch (error) {
  if (
    error instanceof MonitoringCancelledError &&
    controller.signal.aborted
  ) {
    console.log(
      "[monitoring-worker] Startup cancelled"
    );
  } else {
    console.error("[monitoring-worker] Worker failed", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    exitCode = 1;
  }
} finally {
    controller.abort();

    try {
      await mongoose.disconnect();

      console.log(
        "[monitoring-worker] Database disconnected"
      );
    } catch (error) {
      console.error(
        "[monitoring-worker] Database disconnection failed",
        {
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
        }
      );

      exitCode = 1;
    } finally {
      process.removeListener("SIGINT", handleSIGINT);
      process.removeListener("SIGTERM", handleSIGTERM);
    }
  }

  return exitCode;
}