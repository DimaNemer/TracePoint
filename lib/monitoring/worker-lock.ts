import { randomUUID } from "node:crypto";

import {
  WorkerLockModel,
} from "../../models/worker-lock";

import {
  WORKER_LOCK_ID,
  WORKER_LEASE_DURATION_MS,
} from "./constants";

type WorkerOwnership = {
  workerId: string;
  lockToken: string;
};

type WorkerRecoveryOptions = {
  expectedWorkerId: string;
  confirmedStopped: boolean;
};

type WorkerRecoveryResult =
  | {
      recovered: true;
      previousWorkerId: string;
    }
  | {
      recovered: false;
      reason:
        | "CONFIRMATION_REQUIRED"
        | "LOCK_NOT_FOUND"
        | "LOCK_AVAILABLE"
        | "INVALID_LOCK_STATE"
        | "OWNER_MISMATCH"
        | "LEASE_ACTIVE"
        | "LOCK_CHANGED";
    };

function validateWorkerId(workerId: string) {
  if (!workerId.trim()) {
    throw new Error("Worker ID is required");
  }
}

function validateDate(now: Date) {
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid worker lock date");
  }
}

function validateOwnership(
  ownership: WorkerOwnership
) {
  validateWorkerId(ownership.workerId);

  if (!ownership.lockToken.trim()) {
    throw new Error("Worker lock token is required");
  }
}

// ==========================================
// 1. Initialize the singleton lock
// ==========================================

export async function initializeWorkerLock() {
  try {
    await WorkerLockModel.updateOne(
      {
        _id: WORKER_LOCK_ID,
      },
      {
        $setOnInsert: {
          ownerId: null,
          lockToken: null,
          acquiredAt: null,
          heartbeatAt: null,
          leaseExpiresAt: null,
        },
      },
      {
        upsert: true,
        runValidators: true,
        timestamps: false,
      }
    );
  } catch (error) {
    // Another worker may initialize the
    // same singleton document concurrently.

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      return;
    }

    throw error;
  }
}

// ==========================================
// 2. Acquire worker ownership
// ==========================================

export async function acquireWorkerLock(
  workerId: string,
  now?: Date
) {
  validateWorkerId(workerId);

  if (now) {
    validateDate(now);
  }

  await initializeWorkerLock();

  const currentTime = now ?? new Date();

  const lockToken = randomUUID();

  const leaseExpiresAt = new Date(
    currentTime.getTime() +
      WORKER_LEASE_DURATION_MS
  );

  const lock = await WorkerLockModel
    .findOneAndUpdate(
      {
        _id: WORKER_LOCK_ID,
        ownerId: null,
        lockToken: null,
      },
      {
        $set: {
          ownerId: workerId,
          lockToken,
          acquiredAt: currentTime,
          heartbeatAt: currentTime,
          leaseExpiresAt,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    )
    .lean()
    .exec();

  if (!lock) {
    return {
      acquired: false,
      reason: "LOCK_UNAVAILABLE",
    } as const;
  }

  return {
    acquired: true,
    workerId,
    lockToken,
    acquiredAt: currentTime,
    leaseExpiresAt,
  } as const;
}

// ==========================================
// 3. Renew worker ownership
// ==========================================

export async function renewWorkerLock(
  ownership: WorkerOwnership,
  now = new Date()
) {
  validateOwnership(ownership);
  validateDate(now);

  const leaseExpiresAt = new Date(
    now.getTime() + WORKER_LEASE_DURATION_MS
  );

  const updated = await WorkerLockModel.updateOne(
    {
      _id: WORKER_LOCK_ID,
      ownerId: ownership.workerId,
      lockToken: ownership.lockToken,

      leaseExpiresAt: {
        $gt: now,
      },
    },
    {
      $max: {
        heartbeatAt: now,
        leaseExpiresAt,
      },
    },
    {
      runValidators: true,
    }
  );

  return {
    renewed: updated.matchedCount === 1,
  };
}

// ==========================================
// 4. Verify current ownership
// ==========================================

export async function verifyWorkerLock(
  ownership: WorkerOwnership,
  now?: Date
) {
  validateOwnership(ownership);

  if (now) {
    validateDate(now);
  }

  const lock = await WorkerLockModel
    .findOne({
      _id: WORKER_LOCK_ID,
      ownerId: ownership.workerId,
      lockToken: ownership.lockToken,
    })
    .select("leaseExpiresAt")
    .lean()
    .exec();

  const currentTime = now ?? new Date();

  if (
    !lock?.leaseExpiresAt ||
    lock.leaseExpiresAt <= currentTime
  ) {
    return {
      owned: false,
    } as const;
  }

  return {
    owned: true,
    leaseExpiresAt: lock.leaseExpiresAt,
  } as const;
}

// ==========================================
// 5. Release worker ownership
// ==========================================

export async function releaseWorkerLock(
  ownership: WorkerOwnership
) {
  validateOwnership(ownership);

  const updated = await WorkerLockModel.updateOne(
    {
      _id: WORKER_LOCK_ID,
      ownerId: ownership.workerId,
      lockToken: ownership.lockToken,
    },
    {
      $set: {
        ownerId: null,
        lockToken: null,
        acquiredAt: null,
        heartbeatAt: null,
        leaseExpiresAt: null,
      },
    },
    {
      runValidators: true,
    }
  );

  return {
    released: updated.modifiedCount === 1,
  };
}

// ==========================================
// 6. Recover expired worker ownership
// ==========================================

export async function recoverExpiredWorkerLock(
  options: WorkerRecoveryOptions,
  now?: Date
): Promise<WorkerRecoveryResult> {
  validateWorkerId(options.expectedWorkerId);

  if (now) {
    validateDate(now);
  }

  // Recovery requires explicit operator confirmation.

  if (options.confirmedStopped !== true) {
    return {
      recovered: false,
      reason: "CONFIRMATION_REQUIRED",
    };
  }

  // Read the current lock.

  const lock = await WorkerLockModel
    .findById(WORKER_LOCK_ID)
    .select("+lockToken")
    .lean()
    .exec();

  if (!lock) {
    return {
      recovered: false,
      reason: "LOCK_NOT_FOUND",
    };
  }

  // An available lock does not require recovery.

  if (
    lock.ownerId === null &&
    lock.lockToken === null &&
    lock.acquiredAt === null &&
    lock.heartbeatAt === null &&
    lock.leaseExpiresAt === null
  ) {
    return {
      recovered: false,
      reason: "LOCK_AVAILABLE",
    };
  }

  // Reject inconsistent lock documents.

  if (
    !lock.ownerId?.trim() ||
    !lock.lockToken?.trim() ||
    !lock.acquiredAt ||
    !lock.heartbeatAt ||
    !lock.leaseExpiresAt
  ) {
    return {
      recovered: false,
      reason: "INVALID_LOCK_STATE",
    };
  }

  // Ensure the operator confirmed the correct worker.

  if (lock.ownerId !== options.expectedWorkerId) {
    return {
      recovered: false,
      reason: "OWNER_MISMATCH",
    };
  }

  const currentTime = now ?? new Date();

  // Never recover a valid lease.

  if (lock.leaseExpiresAt > currentTime) {
    return {
      recovered: false,
      reason: "LEASE_ACTIVE",
    };
  }

  // Atomically release the expired lock.

  const updated = await WorkerLockModel.updateOne(
    {
      _id: WORKER_LOCK_ID,
      ownerId: lock.ownerId,
      lockToken: lock.lockToken,
      acquiredAt: lock.acquiredAt,
      heartbeatAt: lock.heartbeatAt,

      leaseExpiresAt: {
        $eq: lock.leaseExpiresAt,
        $lte: currentTime,
      },
    },
    {
      $set: {
        ownerId: null,
        lockToken: null,
        acquiredAt: null,
        heartbeatAt: null,
        leaseExpiresAt: null,
      },
    },
    {
      runValidators: true,
    }
  );

  if (updated.modifiedCount !== 1) {
    return {
      recovered: false,
      reason: "LOCK_CHANGED",
    };
  }

  return {
    recovered: true,
    previousWorkerId: lock.ownerId,
  };
}