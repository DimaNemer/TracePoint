import { WorkerLockModel } from "../../models/worker-lock";

import { releaseWorkerLock } from "./worker-lock";

import { WORKER_LOCK_ID } from "./constants";

import {
  classifyDatabaseError,
} from "../database/classify-database-error";

import {
  calculateBackoffDelay,
} from "../utils/exponential-backoff";

type WorkerOwnership = {
  workerId: string;
  lockToken: string;
};

type LockState =
  | "RELEASED"
  | "STILL_OWNED"
  | "UNVERIFIED";

const MAX_ATTEMPTS = 3;

async function inspectLockState(
  ownership: WorkerOwnership
): Promise<LockState> {
  const lock = await WorkerLockModel
    .findById(WORKER_LOCK_ID)
    .select("+lockToken")
    .read("primary")
    .lean()
    .exec();

  if (!lock) {
    return "UNVERIFIED";
  }

  const alreadyReleased =
    lock.ownerId === null &&
    lock.lockToken === null &&
    lock.acquiredAt === null &&
    lock.heartbeatAt === null &&
    lock.leaseExpiresAt === null;

  if (alreadyReleased) {
    return "RELEASED";
  }

  if (
    lock.ownerId === ownership.workerId &&
    lock.lockToken === ownership.lockToken &&
    lock.acquiredAt &&
    lock.heartbeatAt &&
    lock.leaseExpiresAt
  ) {
    return "STILL_OWNED";
  }

  return "UNVERIFIED";
}

export async function releaseWorkerLockWithRetry(
  ownership: WorkerOwnership
): Promise<{ released: boolean }> {
  if (
    !ownership.workerId.trim() ||
    !ownership.lockToken.trim()
  ) {
    throw new Error("Invalid worker ownership");
  }

  let requiresVerification = false;

  for (
    let attempt = 1;
    attempt <= MAX_ATTEMPTS;
    attempt++
  ) {
    try {
      // Verify ownership before repeating an uncertain write.

      if (requiresVerification) {
        const state = await inspectLockState(ownership);

        if (state === "RELEASED") {
          return { released: true };
        }

        if (state !== "STILL_OWNED") {
          return { released: false };
        }
      }

      requiresVerification = true;

      const result = await releaseWorkerLock(ownership);

      if (result.released) {
        return result;
      }

      const state = await inspectLockState(ownership);

      return {
        released: state === "RELEASED",
      };
    } catch (error) {
      const category = classifyDatabaseError(error);

    if (category !== "TRANSIENT") {
  throw error;
}

if (attempt === MAX_ATTEMPTS) {
  if (requiresVerification) {
    const state = await inspectLockState(ownership);

    if (state === "RELEASED") {
      return { released: true };
    }
  }

  throw error;
}

      const delayMs = calculateBackoffDelay(
        attempt - 1
      );

      console.warn("[worker-lock-release-retry]", {
        workerId: ownership.workerId,
        attempt,
        maxAttempts: MAX_ATTEMPTS,
        delayMs,
        category,
        errorName:
          error instanceof Error
            ? error.name
            : "UnknownError",
      });

      await new Promise<void>((resolve) => {
        setTimeout(resolve, delayMs);
      });
    }
  }

  return { released: false };
}