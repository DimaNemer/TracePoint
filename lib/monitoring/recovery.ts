import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  CHECK_INTERVAL_MS,
} from "./constants";

import {
  calculateExpiration,
} from "./retention";

export async function recoverExpiredChecks(
  now = new Date()
) {
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid recovery date");
  }

  const oldestAllowedSlot = new Date(
    now.getTime() - CHECK_INTERVAL_MS
  );

  const expiresAt = calculateExpiration(now);

  // ==========================================
  // 1. Mark outdated pending checks as MISSED
  // ==========================================

  const missedPending =
    await ScheduledCheckModel.updateMany(
      {
        state: "PENDING",
        scheduledAt: {
          $lte: oldestAllowedSlot,
        },
      },
      {
        $set: {
          state: "MISSED",
          completedAt: now,
          expiresAt,
        },
      },
      {
        runValidators: true,
      }
    );

  // ==========================================
  // 2. Mark outdated expired claims as MISSED
  // ==========================================

  const missedClaimed =
    await ScheduledCheckModel.updateMany(
      {
        state: "CLAIMED",

        leaseExpiresAt: {
          $ne: null,
          $lte: now,
        },

        scheduledAt: {
          $lte: oldestAllowedSlot,
        },
      },
      {
        $set: {
          state: "MISSED",
          completedAt: now,
          expiresAt,
        },
      },
      {
        runValidators: true,
      }
    );

  // ==========================================
  // 3. Release eligible expired claims
  // ==========================================

  const releasedClaims =
    await ScheduledCheckModel.updateMany(
      {
        state: "CLAIMED",

        leaseExpiresAt: {
          $ne: null,
          $lte: now,
        },

        scheduledAt: {
          $gt: oldestAllowedSlot,
          $lte: now,
        },
      },
      {
        $set: {
          state: "PENDING",
          claimedBy: null,
          claimToken: null,
          claimedAt: null,
          leaseExpiresAt: null,
          startedAt: null,
          completedAt: null,
          expiresAt: null,
        },
      },
      {
        runValidators: true,
      }
    );

  // ==========================================
  // 4. Mark expired running checks INTERRUPTED
  // ==========================================

  const interruptedRunning =
    await ScheduledCheckModel.updateMany(
      {
        state: "RUNNING",

        leaseExpiresAt: {
          $ne: null,
          $lte: now,
        },
      },
      {
        $set: {
          state: "INTERRUPTED",
          completedAt: now,
          expiresAt,
        },
      },
      {
        runValidators: true,
      }
    );

  // ==========================================
  // Recovery summary
  // ==========================================

  return {
    missedPending: missedPending.modifiedCount,

    missedClaimed: missedClaimed.modifiedCount,

    releasedClaims: releasedClaims.modifiedCount,

    interruptedRunning:
      interruptedRunning.modifiedCount,

    totalRecovered:
      missedPending.modifiedCount +
      missedClaimed.modifiedCount +
      releasedClaims.modifiedCount +
      interruptedRunning.modifiedCount,
  };
}