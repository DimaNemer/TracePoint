import {
  WORKER_HEARTBEAT_INTERVAL_MS,
  WORKER_LEASE_DURATION_MS,
} from "./constants";

import {
  renewWorkerLock,
} from "./worker-lock";

type WorkerHeartbeatOptions = {
  workerId: string;
  lockToken: string;
  leaseExpiresAt: Date;
  controller: AbortController;
};

export function startWorkerHeartbeat(
  options: WorkerHeartbeatOptions
) {
  const {
    workerId,
    lockToken,
    leaseExpiresAt,
    controller,
  } = options;

  if (!workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  if (!lockToken.trim()) {
    throw new Error("Worker lock token is required");
  }

  if (
    !Number.isFinite(leaseExpiresAt.getTime())
  ) {
    throw new RangeError("Invalid lease expiration");
  }

  let stopped = false;

  let currentLeaseExpiresAt =
    leaseExpiresAt.getTime();

  let heartbeatTimer:
    | ReturnType<typeof setTimeout>
    | undefined;

  let deadlineTimer:
    | ReturnType<typeof setTimeout>
    | undefined;

  let activeRenewal:
    | Promise<void>
    | undefined;

  function clearTimers() {
    if (heartbeatTimer !== undefined) {
      clearTimeout(heartbeatTimer);

      heartbeatTimer = undefined;
    }

    if (deadlineTimer !== undefined) {
      clearTimeout(deadlineTimer);

      deadlineTimer = undefined;
    }
  }

  function stopScheduling() {
    stopped = true;

    clearTimers();

    controller.signal.removeEventListener(
      "abort",
      stopScheduling
    );
  }

  function cancelWorker(
    reason:
      | "LEASE_EXPIRED"
      | "OWNERSHIP_LOST"
      | "RENEWAL_FAILED"
  ) {
    if (stopped) {
      return;
    }

    console.error(
      "[monitoring-worker-heartbeat]",
      { reason }
    );

    stopScheduling();

    controller.abort();
  }

  function scheduleDeadline() {
    if (deadlineTimer !== undefined) {
      clearTimeout(deadlineTimer);
    }

    const remainingMs =
      currentLeaseExpiresAt - Date.now();

    if (remainingMs <= 0) {
      cancelWorker("LEASE_EXPIRED");

      return;
    }

    deadlineTimer = setTimeout(() => {
      cancelWorker("LEASE_EXPIRED");
    }, remainingMs);
  }

  function scheduleHeartbeat() {
    if (
      stopped ||
      controller.signal.aborted
    ) {
      return;
    }

    heartbeatTimer = setTimeout(() => {
      heartbeatTimer = undefined;

      activeRenewal = runHeartbeat()
        .finally(() => {
          activeRenewal = undefined;
        });
    }, WORKER_HEARTBEAT_INTERVAL_MS);
  }

  async function runHeartbeat() {
    if (
      stopped ||
      controller.signal.aborted
    ) {
      return;
    }

    const renewalTime = new Date();

    const previousDeadline =
      currentLeaseExpiresAt;

    if (
      renewalTime.getTime() >=
      previousDeadline
    ) {
      cancelWorker("LEASE_EXPIRED");

      return;
    }

    try {
      const result = await renewWorkerLock(
        {
          workerId,
          lockToken,
        },
        renewalTime
      );

      // Shutdown may occur during renewal.

      if (
        stopped ||
        controller.signal.aborted
      ) {
        return;
      }

      // A late renewal must not restore
      // an already expired local lease.

      if (Date.now() >= previousDeadline) {
        cancelWorker("LEASE_EXPIRED");

        return;
      }

      if (!result.renewed) {
        cancelWorker("OWNERSHIP_LOST");

        return;
      }

      currentLeaseExpiresAt = Math.max(
        previousDeadline,
        renewalTime.getTime() +
          WORKER_LEASE_DURATION_MS
      );

      scheduleDeadline();

      scheduleHeartbeat();
    } catch {
      cancelWorker("RENEWAL_FAILED");
    }
  }

  async function stop(): Promise<void> {
    stopScheduling();

    // Wait for any ongoing database renewal.

    await activeRenewal;
  }

  if (controller.signal.aborted) {
    stopScheduling();
  } else {
    controller.signal.addEventListener(
      "abort",
      stopScheduling,
      { once: true }
    );

    scheduleDeadline();

    scheduleHeartbeat();
  }

  return {
    stop,
  };
}