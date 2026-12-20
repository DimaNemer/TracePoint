import { randomUUID } from "node:crypto";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  CHECK_INTERVAL_MS,
  CHECK_LEASE_DURATION_MS,
} from "./constants";

export async function claimNextCheck(
  workerId: string,
  now = new Date()
) {
  if (!workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid claim date");
  }

  const claimToken = randomUUID();

  const leaseExpiresAt = new Date(
    now.getTime() + CHECK_LEASE_DURATION_MS
  );

  const oldestAllowedSlot = new Date(
    now.getTime() - CHECK_INTERVAL_MS
  );

  const claimedCheck =
    await ScheduledCheckModel.findOneAndUpdate(
      {
        state: "PENDING",

        scheduledAt: {
          $gt: oldestAllowedSlot,
          $lte: now,
        },
      },
      {
        $set: {
          state: "CLAIMED",
          claimedBy: workerId,
          claimToken,
          claimedAt: now,
          leaseExpiresAt,
        },
      },
      {
        sort: {
          scheduledAt: 1,
          _id: 1,
        },
        returnDocument: "after",
        runValidators: true,
      }
    )
      .lean()
      .exec();

  return claimedCheck;
}