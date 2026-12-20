import {
  randomUUID,
} from "node:crypto";

import { acquireWorkerLock } from "./worker-lock";

import {
  releaseWorkerLockWithRetry,
} from "./release-worker-lock-with-retry";

import {
  startWorkerHeartbeat,
} from "./worker-heartbeat";

import {
  runWorkerCycle,
} from "./worker-cycle";

import {
  abortableDelay,
} from "./abortable-delay";

import {
  MonitoringCancelledError,
} from "./cancellation";

import {
  type WorkerExecutionContext,
} from "./worker-context";
import {
  classifyDatabaseError,
  type DatabaseErrorCategory,
} from "../database/classify-database-error";
type WorkerSupervisorOptions = {
  workerId?: string;
  signal?: AbortSignal;
};

type WorkerStopReason =
  | "SHUTDOWN_REQUESTED"
  | "LOCK_UNAVAILABLE"
  | "OWNERSHIP_LOST"
  | "CYCLE_STOPPED"
  | "WORKER_FAILURE"
  | "CLEANUP_FAILED";

type WorkerSupervisorResult = {
  workerId: string;
  reason: WorkerStopReason;
  completedCycles: number;
  lockAcquired: boolean;
  lockReleased: boolean;
  failureCategory?: DatabaseErrorCategory;
};

const POLL_INTERVAL_MS = 5000;

export async function runWorkerSupervisor(
  options: WorkerSupervisorOptions = {}
): Promise<WorkerSupervisorResult> {
  const workerId =
    options.workerId ??
    `worker-${randomUUID()}`;

  if (!workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  const controller = new AbortController();

  const summary: WorkerSupervisorResult = {
    workerId,
    reason: "SHUTDOWN_REQUESTED",
    completedCycles: 0,
    lockAcquired: false,
    lockReleased: false,
  };

  let ownership:
    | {
        workerId: string;
        lockToken: string;
      }
    | undefined;

  let heartbeat:
    | ReturnType<typeof startWorkerHeartbeat>
    | undefined;

  function requestShutdown() {
    controller.abort();
  }

  if (options.signal?.aborted) {
    return summary;
  }

  options.signal?.addEventListener(
    "abort",
    requestShutdown,
    { once: true }
  );

  try {
    // 1. Acquire global worker ownership.

    const lock = await acquireWorkerLock(
      workerId
    );

    if (!lock.acquired) {
      summary.reason =
        options.signal?.aborted
          ? "SHUTDOWN_REQUESTED"
          : "LOCK_UNAVAILABLE";

      return summary;
    }

    ownership = {
      workerId,
      lockToken: lock.lockToken,
    };

    summary.lockAcquired = true;

    // Shutdown may occur during acquisition.

    if (controller.signal.aborted) {
      return summary;
    }

    // 2. Create shared execution context.

    const context: WorkerExecutionContext = {
      ...ownership,
      signal: controller.signal,
    };

    // 3. Start heartbeat renewal.

    heartbeat = startWorkerHeartbeat({
      ...ownership,
      leaseExpiresAt: lock.leaseExpiresAt,
      controller,
    });

    // 4. Run continuous monitoring cycles.

    while (!controller.signal.aborted) {
      const cycle = await runWorkerCycle(
        context
      );

      if (cycle.status === "STOPPED") {
        summary.reason =
          options.signal?.aborted
            ? "SHUTDOWN_REQUESTED"
            : controller.signal.aborted
              ? "OWNERSHIP_LOST"
              : "CYCLE_STOPPED";

        controller.abort();

        break;
      }

      summary.completedCycles++;

      // Do not wait if shutdown was requested.

      if (controller.signal.aborted) {
        break;
      }

      // 5. Wait before the next cycle.

      await abortableDelay(
        POLL_INTERVAL_MS,
        controller.signal
      );
    }

    if (
      controller.signal.aborted &&
      summary.reason === "SHUTDOWN_REQUESTED" &&
      !options.signal?.aborted
    ) {
      summary.reason = "OWNERSHIP_LOST";
    }
  } catch (error) {
    if (
      error instanceof MonitoringCancelledError
    ) {
      summary.reason =
        options.signal?.aborted
          ? "SHUTDOWN_REQUESTED"
          : "OWNERSHIP_LOST";
    } else {
      summary.reason = "WORKER_FAILURE";
summary.failureCategory =
  classifyDatabaseError(error);
      console.error(
        "[monitoring-worker-supervisor]",
        {
          workerId,
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
        }
      );
    }
  } finally {
    // 6. Prevent any further monitoring.

    controller.abort();

    options.signal?.removeEventListener(
      "abort",
      requestShutdown
    );

    let heartbeatStopped = true;

    // 7. Drain active heartbeat renewal.

    if (heartbeat) {
      try {
        await heartbeat.stop();
      } catch {
        heartbeatStopped = false;

        summary.reason = "CLEANUP_FAILED";

        console.error(
          "[monitoring-worker-supervisor]",
          {
            workerId,
            reason: "HEARTBEAT_STOP_FAILED",
          }
        );
      }
    }

    // 8. Release ownership only after
    // the heartbeat has settled.

    if (ownership && heartbeatStopped) {
      try {
        const release =
  await releaseWorkerLockWithRetry(ownership);

        summary.lockReleased =
          release.released;

        if (!release.released) {
          summary.reason = "CLEANUP_FAILED";

          console.error(
            "[monitoring-worker-supervisor]",
            {
              workerId,
              reason: "LOCK_RELEASE_FAILED",
            }
          );
        }
      } catch {
        summary.reason = "CLEANUP_FAILED";

        console.error(
          "[monitoring-worker-supervisor]",
          {
            workerId,
            reason: "LOCK_RELEASE_FAILED",
          }
        );
      }
    }
  }

  return summary;
}