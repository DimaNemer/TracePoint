import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";

import {
  connectDatabase,
} from "../lib/database/connection";

import {
  createResendTransport,
} from "../lib/monitoring/email-transport";

import {
  runNotificationCycle,
} from "../lib/monitoring/notification-processor";

import {
  abortableDelay,
} from "../lib/monitoring/abortable-delay";

loadEnvConfig(process.cwd());

async function main() {
  if (
    process.env.NOTIFICATION_EMAIL_MODE !==
    "resend"
  ) {
    console.log(
      "[notification-worker] Email delivery disabled"
    );

    return;
  }

  const apiKey = process.env.RESEND_API_KEY;

  const from =
    process.env.NOTIFICATION_EMAIL_FROM;

  if (!apiKey || !from) {
    throw new Error(
      "Missing notification email configuration"
    );
  }

  const sendEmail = createResendTransport(
    apiKey,
    from
  );

  const controller = new AbortController();

  const shutdown = () => {
    controller.abort();
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  try {
    await connectDatabase();

    console.log(
      "[notification-worker] Started"
    );

    while (!controller.signal.aborted) {
      try {
        const processed =
          await runNotificationCycle(
            sendEmail,
            controller.signal,

            process.env
              .NOTIFICATION_TEST_RECIPIENT
          );

        if (processed > 0) {
          console.log(
            "[notification-worker] Jobs processed",
            { processed }
          );
        }
      } catch (error) {
        if (controller.signal.aborted) {
          break;
        }

        console.error(
          "[notification-worker] Cycle failed",
          {
            errorName:
              error instanceof Error
                ? error.name
                : "UnknownError",
          }
        );
      }

      if (!controller.signal.aborted) {
        await abortableDelay(
          5000,
          controller.signal
        );
      }
    }
  } catch (error) {
    if (!controller.signal.aborted) {
      throw error;
    }
  } finally {
    process.removeListener(
      "SIGINT",
      shutdown
    );

    process.removeListener(
      "SIGTERM",
      shutdown
    );

    await mongoose.disconnect();

    console.log(
      "[notification-worker] Stopped"
    );
  }
}

main().catch((error: unknown) => {
  console.error(
    "[notification-worker] Startup failed",
    {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    }
  );

  process.exitCode = 1;
});