import mongoose from "mongoose";

import { connectDatabase } from "./connection";

import {
  classifyDatabaseError,
} from "./classify-database-error";

import {
  calculateBackoffDelay,
} from "../utils/exponential-backoff";

import {
  abortableDelay,
} from "../monitoring/abortable-delay";

import {
  throwIfMonitoringCancelled,
} from "../monitoring/cancellation";

type ConnectionRetryOptions = {
  signal: AbortSignal;
  maxAttempts?: number;
};

const DEFAULT_MAX_ATTEMPTS = 5;

export async function connectDatabaseWithRetry(
  options: ConnectionRetryOptions
): Promise<typeof mongoose> {
  const {
    signal,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
  } = options;

  if (
    !Number.isSafeInteger(maxAttempts) ||
    maxAttempts < 1 ||
    maxAttempts > 10
  ) {
    throw new Error("Invalid maximum connection attempts");
  }

  for (
    let attempt = 1;
    attempt <= maxAttempts;
    attempt++
  ) {
    throwIfMonitoringCancelled(signal);

    try {
      const connection = await connectDatabase();

      throwIfMonitoringCancelled(signal);

      return connection;
    } catch (error) {
      throwIfMonitoringCancelled(signal);

      const category = classifyDatabaseError(error);

      if (
        category !== "TRANSIENT" ||
        attempt === maxAttempts
      ) {
        throw error;
      }

      const delayMs = calculateBackoffDelay(
        attempt - 1
      );

      console.warn("[database-retry]", {
        attempt,
        maxAttempts,
        nextAttempt: attempt + 1,
        delayMs,
        category,
        errorName:
          error instanceof Error
            ? error.name
            : "UnknownError",
      });

      await abortableDelay(delayMs, signal);
    }
  }

  throw new Error(
    "Database connection attempts exhausted"
  );
}