import mongoose from "mongoose";

import {
  MonitorModel,
} from "../../models/monitor";
import {
  processMonitorIncidents,
} from "./incident-processor";
import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  CheckResultModel,
} from "../../models/check-result";

import {
  calculateExpiration,
} from "./retention";

import type {
  CheckExecutionResult,
} from "./types";

type CompleteExecutionInput = {
  checkId: mongoose.Types.ObjectId;
  workerId: string;
  claimToken: string;
  result: CheckExecutionResult;
};

export async function completeCheckExecution(
  input: CompleteExecutionInput,
  now?: Date
) {
  if (now && !Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid completion date");
  }

  if (!input.workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  if (!input.claimToken.trim()) {
    throw new Error("Claim token is required");
  }

  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(async () => {

      const currentTime = now ?? new Date();

      // ======================================
      // 1. Verify the running reservation
      // ======================================

      const check = await ScheduledCheckModel
        .findOne({
          _id: input.checkId,
          state: "RUNNING",
          claimedBy: input.workerId,
          claimToken: input.claimToken,

          leaseExpiresAt: {
            $gt: currentTime,
          },
        })
        .session(session)
        .lean()
        .exec();

      if (!check || !check.startedAt) {
        return {
          completed: false,
          reason: "INVALID_RESERVATION",
        } as const;
      }

      const result = input.result;

      // Verify execution timestamps

      if (
        !Number.isFinite(result.startedAt.getTime()) ||
        !Number.isFinite(result.completedAt.getTime()) ||
        result.startedAt < check.startedAt ||
        result.completedAt < result.startedAt ||
        result.completedAt > currentTime
      ) {
        throw new Error("Invalid execution timestamps");
      }

      // ======================================
      // 2. Verify and coordinate with monitor
      // ======================================

      const monitor = await MonitorModel
        .findOneAndUpdate(
          {
            _id: check.monitorId,
            status: "ACTIVE",
            configVersion: check.configVersion,
          },
          {
            $currentDate: {
              updatedAt: true,
            },
          },
          {
            session,
            timestamps: false,
            returnDocument: "after",
          }
        )
    .select(
  "_id lastCheckedAt lastScheduledAt lastProcessedSlotAt"
)
        .lean()
        .exec();

      if (!monitor) {
        return {
          completed: false,
          reason: "MONITOR_NOT_ELIGIBLE",
        } as const;
      }

      const expiresAt = calculateExpiration(
        result.completedAt
      );

      // ======================================
      // 3. Create the monitoring result
      // ======================================

      const [savedResult] =
        await CheckResultModel.create(
          [
            {
              monitorId: check.monitorId,
              scheduledAt: check.scheduledAt,
              configVersion: check.configVersion,

              outcome: result.outcome,
              health: result.health,
              httpStatus: result.httpStatus,
              responseTimeMs: result.responseTimeMs,
              errorCode: result.errorCode,

              startedAt: result.startedAt,
              completedAt: result.completedAt,
              expiresAt,
            },
          ],
          { session }
        );

      // ======================================
      // 4. Mark scheduled check as COMPLETED
      // ======================================

      const completionTime = now ?? new Date();

      const checkUpdate =
        await ScheduledCheckModel.updateOne(
          {
            _id: check._id,
            state: "RUNNING",
            claimedBy: input.workerId,
            claimToken: input.claimToken,

            leaseExpiresAt: {
              $gt: completionTime,
            },
          },
          {
            $set: {
              state: "COMPLETED",
              completedAt: result.completedAt,
              expiresAt,
            },
          },
          {
            session,
            runValidators: true,
          }
        );

      if (checkUpdate.modifiedCount !== 1) {
        throw new Error(
          "Failed to complete scheduled check"
        );
      }

      // ======================================
     // ======================================
// 5. Update the latest monitor summary
// ======================================

const monitorUpdate =
  await MonitorModel.updateOne(
    {
      _id: check.monitorId,
      status: "ACTIVE",
      configVersion: check.configVersion,

      $or: [
        {
          lastScheduledAt: null,
        },
        {
          lastScheduledAt: {
            $lt: check.scheduledAt,
          },
        },
      ],
    },
    {
      $set: {
        lastHealth: result.health,
        lastCheckedAt: result.completedAt,
        lastScheduledAt: check.scheduledAt,
        lastHttpStatus: result.httpStatus,
        lastResponseTimeMs: result.responseTimeMs,

        lastErrorType:
          result.outcome === "HTTP_RESPONSE"
            ? null
            : result.outcome,
      },
    },
    {
      session,
      runValidators: true,
    }
  );
// ======================================
// 6. Process incidents in scheduled order
// ======================================

await processMonitorIncidents(
  {
    monitorId: check.monitorId,
    configVersion: check.configVersion,
  },
  session
);
      // ======================================
      // 6. Return completion summary
      // ======================================

      return {
        completed: true,
        checkId: check._id,
        resultId: savedResult._id,
        monitorId: check.monitorId,
        health: result.health,

        summaryUpdated:
          monitorUpdate.modifiedCount === 1,
      } as const;
    });
  } finally {
    await session.endSession();
  }
}