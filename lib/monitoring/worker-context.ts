import {
  verifyWorkerLock,
} from "./worker-lock";

import {
  REQUEST_TIMEOUT_MS,
  DISPATCH_SAFETY_MARGIN_MS,
} from "./constants";

import {
  MonitoringCancelledError,
  throwIfMonitoringCancelled,
} from "./cancellation";

export type WorkerExecutionContext = {
  workerId: string;
  lockToken: string;
  signal: AbortSignal;
};

export async function assertWorkerOwnership(
  context: WorkerExecutionContext,
  minimumRemainingMs = 0
): Promise<void> {
  throwIfMonitoringCancelled(
    context.signal
  );

  if (
    !Number.isFinite(minimumRemainingMs) ||
    minimumRemainingMs < 0
  ) {
    throw new RangeError(
      "Invalid minimum remaining lease"
    );
  }

  const ownership = await verifyWorkerLock({
    workerId: context.workerId,
    lockToken: context.lockToken,
  });

  // Cancellation may happen during the DB query.

  throwIfMonitoringCancelled(
    context.signal
  );

  if (!ownership.owned) {
    throw new MonitoringCancelledError();
  }

  const remainingLeaseMs =
    ownership.leaseExpiresAt.getTime() -
    Date.now();

  if (
    remainingLeaseMs <= 0 ||
    remainingLeaseMs < minimumRemainingMs
  ) {
    throw new MonitoringCancelledError();
  }
}

export async function assertWorkerDispatchAllowed(
  context: WorkerExecutionContext
): Promise<void> {
  await assertWorkerOwnership(
    context,
    REQUEST_TIMEOUT_MS +
      DISPATCH_SAFETY_MARGIN_MS
  );
}