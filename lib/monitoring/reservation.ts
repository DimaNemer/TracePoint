import mongoose from "mongoose";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import { calculateExpiration } from "./retention";

type ReservationInput = {
  checkId: mongoose.Types.ObjectId;
  workerId: string;
  claimToken: string;
};

type FinalizeReservationInput =
  ReservationInput &
    (
      | {
          expectedState: "CLAIMED";
          terminalState: "MISSED";
        }
      | {
          expectedState: "RUNNING";
          terminalState: "INTERRUPTED";
        }
    );

export async function finalizeReservation(
  input: FinalizeReservationInput,
  now = new Date()
) {
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid finalization date");
  }

  if (!input.workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  if (!input.claimToken.trim()) {
    throw new Error("Claim token is required");
  }

  const updated = await ScheduledCheckModel.updateOne(
    {
      _id: input.checkId,
      state: input.expectedState,
      claimedBy: input.workerId,
      claimToken: input.claimToken,

      leaseExpiresAt: {
        $gt: now,
      },
    },
    {
      $set: {
        state: input.terminalState,
        completedAt: now,
        expiresAt: calculateExpiration(now),
      },
    },
    {
      runValidators: true,
    }
  );

  return {
    finalized: updated.modifiedCount === 1,
  };
}