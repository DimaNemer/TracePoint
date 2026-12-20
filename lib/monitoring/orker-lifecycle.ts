import mongoose from "mongoose";

import { connectDatabase } from "../database/connection";

import { runWorkerSupervisor } from "./worker-supervisor";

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

    await connectDatabase();

    console.log("[monitoring-worker] Database connected", {
      database: mongoose.connection.name,
    });

    if (!controller.signal.aborted) {
      const result = await runWorkerSupervisor({
        signal: controller.signal,
      });

      console.log("[monitoring-worker] Supervisor stopped", {
        workerId: result.workerId,
        reason: result.reason,
        completedCycles: result.completedCycles,
        lockAcquired: result.lockAcquired,
        lockReleased: result.lockReleased,
      });

      if (result.reason !== "SHUTDOWN_REQUESTED") {
        exitCode = 1;
      }
    }
  } catch (error) {
    console.error("[monitoring-worker] Worker failed", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    exitCode = 1;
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