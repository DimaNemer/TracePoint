import type {
  DatabaseErrorCategory,
} from "../database/classify-database-error";

type WorkerRestartContext = {
  reason: string;
  lockAcquired: boolean;
  lockReleased: boolean;
failureCategory?: DatabaseErrorCategory;
  restartCount: number;
  signal: AbortSignal;
};

export const MAX_WORKER_RESTARTS = 3;

export function shouldRestartWorker(
  context: WorkerRestartContext
): boolean {
  if (context.signal.aborted) {
    return false;
  }

  if (
    !Number.isSafeInteger(context.restartCount) ||
    context.restartCount < 0 ||
    context.restartCount >= MAX_WORKER_RESTARTS
  ) {
    return false;
  }

  if (context.reason !== "WORKER_FAILURE") {
    return false;
  }

  if (
    !context.lockAcquired ||
    !context.lockReleased
  ) {
    return false;
  }

return context.failureCategory === "TRANSIENT";
}