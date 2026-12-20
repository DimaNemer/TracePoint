import mongoose from "mongoose";

import { connectDatabase } from "../database/connection";
import { recoverExpiredWorkerLock } from "./worker-lock";

export async function runWorkerRecoveryCommand(
  args: string[]
): Promise<number> {
  // 1. Validate command arguments.

  if (
    args.length !== 2 ||
    !args[0]?.trim() ||
    args[0].startsWith("--") ||
    args[1] !== "--confirm-stopped"
  ) {
    console.error(
      "Usage: npm run worker:recover -- <worker-id> --confirm-stopped"
    );

    return 1;
  }

  const expectedWorkerId = args[0];

  let exitCode = 0;

  try {
    // 2. Connect to the database.

    await connectDatabase();

    console.log("[worker-recovery] Database connected", {
      database: mongoose.connection.name,
    });

    // 3. Attempt safe recovery.

    const result = await recoverExpiredWorkerLock({
      expectedWorkerId,
      confirmedStopped: true,
    });

    // 4. Report the recovery outcome.

    if (result.recovered) {
      console.log("[worker-recovery] Lock recovered", {
        previousWorkerId: result.previousWorkerId,
      });
    } else {
      console.error("[worker-recovery] Recovery rejected", {
        reason: result.reason,
      });

      exitCode = 1;
    }
  } catch (error) {
    console.error("[worker-recovery] Recovery failed", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    exitCode = 1;
  } finally {
    // 5. Always close the database connection.

    try {
      await mongoose.disconnect();

      console.log(
        "[worker-recovery] Database disconnected"
      );
    } catch (error) {
      console.error(
        "[worker-recovery] Disconnection failed",
        {
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
        }
      );

      exitCode = 1;
    }
  }

  return exitCode;
}