import {
  recoverExpiredChecks,
} from "./recovery";

import {
  runSchedulerCycle,
} from "./scheduler";

import {
  runExecutionPool,
} from "./execution-pool";

import {
  runIncidentCycle,
} from "./incident-cycle";

import {
  assertWorkerOwnership,
  type WorkerExecutionContext,
} from "./worker-context";

import {
  throwIfMonitoringCancelled,
} from "./cancellation";

export async function runWorkerCycle(
  context: WorkerExecutionContext
) {
  // 1. Verify ownership before recovery.

  await assertWorkerOwnership(context);

  throwIfMonitoringCancelled(
    context.signal
  );

  // 2. Recover abandoned or expired checks.

  const recovery =
    await recoverExpiredChecks();

  // 3. Verify ownership before scheduling.

  await assertWorkerOwnership(context);

  throwIfMonitoringCancelled(
    context.signal
  );

  // 4. Schedule monitors that are due.

  const scheduling =
    await runSchedulerCycle();

  if (scheduling.failedMonitors > 0) {
    return {
      status: "STOPPED",
      reason: "SCHEDULER_FAILURE",
      recovery,
      scheduling,
      execution: null,
    } as const;
  }

  // 5. Verify ownership before execution.

  await assertWorkerOwnership(context);

  throwIfMonitoringCancelled(
    context.signal
  );

  // 6. Execute available checks.

  const execution =
    await runExecutionPool({
      context,
    });

  if (
    execution.stopped ||
    context.signal.aborted
  ) {
    return {
      status: "STOPPED",
      reason: "EXECUTION_STOPPED",
      recovery,
      scheduling,
      execution,
    } as const;
  }

  // 7. Verify ownership before incident processing.

  await assertWorkerOwnership(context);

  throwIfMonitoringCancelled(
    context.signal
  );

  // 8. Process deferred incident transitions.

  await runIncidentCycle(context);

  throwIfMonitoringCancelled(
    context.signal
  );

  return {
    status: "COMPLETED",
    recovery,
    scheduling,
    execution,
  } as const;
}