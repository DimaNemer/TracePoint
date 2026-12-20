import mongoose from "mongoose";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  REQUEST_TIMEOUT_MS,
  DISPATCH_SAFETY_MARGIN_MS,
} from "./constants";

type DispatchInput = {
  checkId: mongoose.Types.ObjectId;
  workerId: string;
  claimToken: string;
};

export async function verifyDispatchReservation(
  input: DispatchInput,
  now?: Date
) {
  if (now && !Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid dispatch date");
  }

  if (!input.workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  if (!input.claimToken.trim()) {
    throw new Error("Claim token is required");
  }

  const check = await ScheduledCheckModel
    .findOne({
      _id: input.checkId,
      state: "RUNNING",
      claimedBy: input.workerId,
      claimToken: input.claimToken,
    })
    .select("leaseExpiresAt")
    .lean()
    .exec();

  if (!check?.leaseExpiresAt) {
    return {
      allowed: false,
      reason: "INVALID_RESERVATION",
    } as const;
  }

  const currentTime = now ?? new Date();

  const remainingLeaseMs =
    check.leaseExpiresAt.getTime() -
    currentTime.getTime();

  const requiredLeaseMs =
    REQUEST_TIMEOUT_MS +
    DISPATCH_SAFETY_MARGIN_MS;

  if (remainingLeaseMs < requiredLeaseMs) {
    return {
      allowed: false,
      reason: "INSUFFICIENT_LEASE",
    } as const;
  }

  return {
    allowed: true,
    remainingLeaseMs,
  } as const;
}