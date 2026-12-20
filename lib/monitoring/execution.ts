import mongoose from "mongoose";

import {
  MonitorModel,
} from "../../models/monitor";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  decrypt,
} from "../security/encryption";

import {
  createMonitorSchema,
} from "../validation/monitor";

import {
  CHECK_INTERVAL_MS,
  CHECK_LEASE_DURATION_MS,
} from "./constants";
type PrepareExecutionInput = {
  checkId: mongoose.Types.ObjectId;
  workerId: string;
  claimToken: string;
};

export async function prepareCheckExecution(
  input: PrepareExecutionInput,
  now = new Date()
) {
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid execution date");
  }

  if (!input.workerId.trim()) {
    throw new Error("Worker ID is required");
  }

  if (!input.claimToken.trim()) {
    throw new Error("Claim token is required");
  }

  const oldestAllowedSlot = new Date(
    now.getTime() - CHECK_INTERVAL_MS
  );

  // 1. Verify the current reservation

  const check = await ScheduledCheckModel
    .findOne({
      _id: input.checkId,
      state: "CLAIMED",
      claimedBy: input.workerId,
      claimToken: input.claimToken,

      leaseExpiresAt: {
        $gt: now,
      },

      scheduledAt: {
        $gt: oldestAllowedSlot,
        $lte: now,
      },
    })
    .lean()
    .exec();

  if (!check) {
    return {
      ready: false,
      reason: "INVALID_CLAIM",
    } as const;
  }

  // 2. Retrieve the current monitor configuration

  const monitor = await MonitorModel
    .findById(check.monitorId)
    .select(
      "_id name url method expectedStatuses status configVersion"
    )
    .select("+encryptedHeaders +encryptedBody")
    .lean()
    .exec();

  if (!monitor) {
    return {
      ready: false,
      reason: "MONITOR_NOT_FOUND",
    } as const;
  }

  // 3. Verify the monitor lifecycle

  if (monitor.status !== "ACTIVE") {
    return {
      ready: false,
      reason: "MONITOR_NOT_ACTIVE",
    } as const;
  }

  // 4. Verify the configuration version

  if (
    monitor.configVersion !== check.configVersion
  ) {
    return {
      ready: false,
      reason: "CONFIG_VERSION_MISMATCH",
    } as const;
  }

  // 5. Decrypt and validate the configuration

  const headers = monitor.encryptedHeaders
    ? JSON.parse(decrypt(monitor.encryptedHeaders))
    : undefined;

  const body = monitor.encryptedBody
    ? JSON.parse(decrypt(monitor.encryptedBody))
    : undefined;

  const configuration = createMonitorSchema.parse({
    name: monitor.name,
    url: monitor.url,
    method: monitor.method,
    expectedStatuses: monitor.expectedStatuses,
    headers,
    body,
  });

  // 6. Return the prepared execution configuration

  return {
    ready: true,

    checkId: check._id,
    monitorId: monitor._id,
    scheduledAt: check.scheduledAt,
    configVersion: check.configVersion,

    workerId: input.workerId,
    claimToken: input.claimToken,

    request: {
      url: configuration.url,
      method: configuration.method,
      expectedStatuses:
        configuration.expectedStatuses,
      headers: configuration.headers,
      body: configuration.body,
    },
  } as const;
}

export async function startCheckExecution(
  input: PrepareExecutionInput,
  now?: Date
) {
  if (now && !Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid execution date");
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

      const oldestAllowedSlot = new Date(
        currentTime.getTime() - CHECK_INTERVAL_MS
      );

      const leaseExpiresAt = new Date(
        currentTime.getTime() + CHECK_LEASE_DURATION_MS
      );

      // 1. Verify the reservation again

      const check = await ScheduledCheckModel
        .findOne({
          _id: input.checkId,
          state: "CLAIMED",
          claimedBy: input.workerId,
          claimToken: input.claimToken,

          leaseExpiresAt: {
            $gt: currentTime,
          },

          scheduledAt: {
            $gt: oldestAllowedSlot,
            $lte: currentTime,
          },
        })
        .session(session)
        .lean()
        .exec();

      if (!check) {
        return {
          started: false,
          reason: "INVALID_CLAIM",
        } as const;
      }

      // 2. Verify and coordinate with the monitor

      const monitorUpdate =
        await MonitorModel.updateOne(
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
          }
        );

      if (monitorUpdate.matchedCount !== 1) {
        return {
          started: false,
          reason: "MONITOR_NOT_ELIGIBLE",
        } as const;
      }

      // 3. Transition the check to RUNNING

      const runningCheck =
        await ScheduledCheckModel.findOneAndUpdate(
          {
            _id: check._id,
            state: "CLAIMED",
            claimedBy: input.workerId,
            claimToken: input.claimToken,

            leaseExpiresAt: {
              $gt: currentTime,
            },
          },
          {
            $set: {
              state: "RUNNING",
              startedAt: currentTime,
              leaseExpiresAt,
            },
          },
          {
            session,
            returnDocument: "after",
            runValidators: true,
          }
        )
          .lean()
          .exec();

      if (!runningCheck) {
        throw new Error(
          "Failed to transition check to RUNNING"
        );
      }

      return {
        started: true,
        checkId: runningCheck._id,
        monitorId: runningCheck.monitorId,
        scheduledAt: runningCheck.scheduledAt,
        configVersion: runningCheck.configVersion,
        startedAt: runningCheck.startedAt,
        leaseExpiresAt: runningCheck.leaseExpiresAt,
      } as const;
    });
  } finally {
    await session.endSession();
  }
}