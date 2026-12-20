import {
  MAX_CONCURRENT_CHECKS,
  MAX_CHECKS_PER_CYCLE,
} from "./constants";

import { processNextCheck } from "./pipeline";

import {
  type WorkerExecutionContext,
} from "./worker-context";

import {
  MonitoringCancelledError,
} from "./cancellation";

type ExecutionPoolOptions = {
  context: WorkerExecutionContext;
  concurrency?: number;
  maxChecks?: number;
};

type ExecutionPoolSummary = {
  attempted: number;
  completed: number;
  skipped: number;
  blocked: number;
  incomplete: number;
  failed: number;
  cancelled: number;
  idle: number;
  peakConcurrency: number;
  stopped: boolean;
};

export async function runExecutionPool(
  options: ExecutionPoolOptions
): Promise<ExecutionPoolSummary> {
  const {
    context,
    concurrency = MAX_CONCURRENT_CHECKS,
    maxChecks = MAX_CHECKS_PER_CYCLE,
  } = options;

  if (!context.workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  if (!context.lockToken.trim()) {
    throw new Error("Worker lock token is required");
  }

  if (
    !Number.isInteger(concurrency) ||
    concurrency < 1 ||
    concurrency > MAX_CONCURRENT_CHECKS
  ) {
    throw new RangeError(
      "Invalid execution concurrency"
    );
  }

  if (
    !Number.isInteger(maxChecks) ||
    maxChecks < 1 ||
    maxChecks > MAX_CHECKS_PER_CYCLE
  ) {
    throw new RangeError(
      "Invalid maximum checks"
    );
  }

  // Create a cancellation controller for this pool.

  const poolController = new AbortController();

  // Combine worker cancellation and pool cancellation.

  const signal = AbortSignal.any([
    context.signal,
    poolController.signal,
  ]);

  const executionContext: WorkerExecutionContext = {
    ...context,
    signal,
  };

  const summary: ExecutionPoolSummary = {
    attempted: 0,
    completed: 0,
    skipped: 0,
    blocked: 0,
    incomplete: 0,
    failed: 0,
    cancelled: 0,
    idle: 0,
    peakConcurrency: 0,
    stopped: false,
  };

  let activeOperations = 0;

  let queueExhausted = false;

  let processingFailed = false;

  function stopPool() {
    poolController.abort();
  }

  async function runSlot() {
    while (
      !signal.aborted &&
      !queueExhausted &&
      !processingFailed &&
      summary.attempted < maxChecks
    ) {
      summary.attempted++;

      activeOperations++;

      summary.peakConcurrency = Math.max(
        summary.peakConcurrency,
        activeOperations
      );

      try {
      const result = await processNextCheck(
  executionContext
);

        switch (result.status) {
          case "COMPLETED":
            summary.completed++;
            break;

          case "SKIPPED":
            summary.skipped++;
            break;

          case "BLOCKED":
            summary.blocked++;
            break;

          case "INCOMPLETE":
            summary.incomplete++;
            break;

          case "FAILED":
            summary.failed++;

            processingFailed = true;

            stopPool();
            break;

          case "IDLE":
            summary.idle++;

            queueExhausted = true;
            break;
        }
      } catch (error) {
        if (
          error instanceof MonitoringCancelledError
        ) {
          summary.cancelled++;

          stopPool();
        } else {
          summary.failed++;

          processingFailed = true;

          stopPool();

          console.error(
            "[monitoring-execution-pool]",
            {
              errorName:
                error instanceof Error
                  ? error.name
                  : "UnknownError",
            }
          );
        }
      } finally {
        activeOperations--;
      }
    }
  }

  const slotCount = Math.min(
    concurrency,
    maxChecks
  );

  const slots = Array.from(
    { length: slotCount },
    () => runSlot()
  );

  // Wait for all active operations to settle.

  await Promise.all(slots);

  summary.stopped =
    signal.aborted || processingFailed;

  return summary;
}