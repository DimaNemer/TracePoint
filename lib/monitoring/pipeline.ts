import { claimNextCheck } from "./claim";

import {
  prepareCheckExecution,
  startCheckExecution,
} from "./execution";

import { executeHttpCheck } from "./http-executor";

import { completeCheckExecution } from "./completion";

import { finalizeReservation } from "./reservation";

import {
  verifyDispatchReservation,
} from "./dispatch";

import { UnsafeUrlError } from "../security/ssrf";

import {
  assertWorkerOwnership,
  assertWorkerDispatchAllowed,
  type WorkerExecutionContext,
} from "./worker-context";

import {
  MonitoringCancelledError,
  throwIfMonitoringCancelled,
} from "./cancellation";

export async function processNextCheck(
  context: WorkerExecutionContext
) {
  const { workerId, lockToken, signal } = context;

  if (!workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  if (!lockToken.trim()) {
    throw new Error("Worker lock token is required");
  }

  // 1. Verify worker ownership before claiming.

  throwIfMonitoringCancelled(signal);

  await assertWorkerOwnership(context);

  throwIfMonitoringCancelled(signal);

  // 2. Claim an available scheduled check.

  const claimed = await claimNextCheck(workerId);

  if (!claimed) {
    throwIfMonitoringCancelled(signal);

    return {
      status: "IDLE",
    } as const;
  }

  if (!claimed.claimToken) {
    throw new Error("Missing claim token");
  }

  const reservation = {
    checkId: claimed._id,
    workerId,
    claimToken: claimed.claimToken,
  };

  let reservationState: "CLAIMED" | "RUNNING" =
    "CLAIMED";

  let phase:
    | "PREPARATION"
    | "AUTHORIZATION"
    | "DISPATCH"
    | "EXECUTION"
    | "COMPLETION" = "PREPARATION";

  try {
    throwIfMonitoringCancelled(signal);

    // 3. Prepare execution configuration.

    const prepared = await prepareCheckExecution(
      reservation
    );

    throwIfMonitoringCancelled(signal);

    if (!prepared.ready) {
      await finalizeReservation({
        ...reservation,
        expectedState: "CLAIMED",
        terminalState: "MISSED",
      });

      return {
        status: "SKIPPED",
        checkId: claimed._id,
        reason: prepared.reason,
      } as const;
    }

    // 4. Authorize execution.

    phase = "AUTHORIZATION";

    await assertWorkerOwnership(context);

    throwIfMonitoringCancelled(signal);

    const started = await startCheckExecution(
      reservation
    );

    if (started.started) {
      reservationState = "RUNNING";
    }

    throwIfMonitoringCancelled(signal);

    if (!started.started) {
      await finalizeReservation({
        ...reservation,
        expectedState: "CLAIMED",
        terminalState: "MISSED",
      });

      return {
        status: "SKIPPED",
        checkId: claimed._id,
        reason: started.reason,
      } as const;
    }

    // 5. Verify ownership and reservation before dispatch.

    phase = "DISPATCH";

    await assertWorkerDispatchAllowed(context);

    const dispatch =
      await verifyDispatchReservation(
        reservation
      );

    throwIfMonitoringCancelled(signal);

    if (!dispatch.allowed) {
      await finalizeReservation({
        ...reservation,
        expectedState: "RUNNING",
        terminalState: "INTERRUPTED",
      });

      return {
        status: "SKIPPED",
        checkId: claimed._id,
        reason: dispatch.reason,
      } as const;
    }

    // 6. Execute the HTTP request.

    phase = "EXECUTION";

    throwIfMonitoringCancelled(signal);

    const result = await executeHttpCheck(
      prepared.request,
      signal
    );

    // 7. Verify ownership before persisting the result.

    phase = "COMPLETION";

    await assertWorkerOwnership(context);

    throwIfMonitoringCancelled(signal);

    const completion =
      await completeCheckExecution({
        ...reservation,
        result,
      });

    if (!completion.completed) {
      return {
        status: "INCOMPLETE",
        checkId: claimed._id,
        reason: completion.reason,
      } as const;
    }

    // 8. Return successful processing.

    return {
      status: "COMPLETED",
      checkId: completion.checkId,
      monitorId: completion.monitorId,
      resultId: completion.resultId,
      health: completion.health,
      summaryUpdated: completion.summaryUpdated,
    } as const;

  } catch (error) {
    // Handle worker cancellation.

    if (
      error instanceof MonitoringCancelledError ||
      signal.aborted
    ) {
      try {
        if (reservationState === "CLAIMED") {
          await finalizeReservation({
            ...reservation,
            expectedState: "CLAIMED",
            terminalState: "MISSED",
          });
        } else {
          await finalizeReservation({
            ...reservation,
            expectedState: "RUNNING",
            terminalState: "INTERRUPTED",
          });
        }
      } catch (cleanupError) {
        console.error("[monitoring-cleanup]", {
          checkId: claimed._id.toString(),

          errorName:
            cleanupError instanceof Error
              ? cleanupError.name
              : "UnknownError",
        });
      }

      // Propagate cancellation to the execution pool.

      throw new MonitoringCancelledError();
    }

    // Handle unsafe destinations.

    if (
      phase === "EXECUTION" &&
      error instanceof UnsafeUrlError
    ) {
      try {
        await finalizeReservation({
          ...reservation,
          expectedState: "RUNNING",
          terminalState: "INTERRUPTED",
        });
      } catch (cleanupError) {
        console.error("[monitoring-cleanup]", {
          checkId: claimed._id.toString(),

          errorName:
            cleanupError instanceof Error
              ? cleanupError.name
              : "UnknownError",
        });
      }

      return {
        status: "BLOCKED",
        checkId: claimed._id,
        reason: "UNSAFE_DESTINATION",
      } as const;
    }

    // Unexpected errors remain recoverable.

    console.error("[monitoring-pipeline]", {
      checkId: claimed._id.toString(),
      phase,

      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    return {
      status: "FAILED",
      checkId: claimed._id,
      phase,
      reason: "PROCESSING_ERROR",
    } as const;
  }
}