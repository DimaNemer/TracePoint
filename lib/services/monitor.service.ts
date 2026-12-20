import "server-only";

import mongoose from "mongoose";

import { connectDB } from "@/lib/mongoose";
import { MonitorModel } from "@/models/monitor";
import { UserModel } from "@/models/user";

import { createMonitorSchema } from "@/lib/validation/monitor";
import { validatePublicUrl } from "@/lib/security/ssrf";
import { encrypt } from "@/lib/security/encryption";
import { AppError } from "@/lib/errors";
import {
  CHECK_INTERVAL_MS,
  MAX_MONITORS_PER_USER as MAX_MONITORS,
} from "@/lib/monitoring/constants";
import {
  NotificationModel,
} from "../../models/notification";
import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";
import {
  CheckResultModel,
} from "../../models/check-result";
import {
  calculateExpiration,
} from "../monitoring/retention";
import {
  IncidentModel,
} from "../../models/incident";

import {
  closeIncident,
} from "../monitoring/incident.service";
export async function createMonitor(
  ownerId: string,
  input: unknown
) {
  if (!mongoose.isObjectIdOrHexString(ownerId)) {
    throw new AppError(
      "INVALID_USER",
      "Invalid user identity",
      401
    );
  }

  const data = createMonitorSchema.parse(input);

  const destination = await validatePublicUrl(data.url);

  const encryptedHeaders =
    data.headers !== undefined
      ? encrypt(JSON.stringify(data.headers))
      : null;

  const encryptedBody =
    data.body !== undefined
      ? encrypt(JSON.stringify(data.body))
      : null;

  await connectDB();

  const userId = new mongoose.Types.ObjectId(ownerId);

  const session = await mongoose.startSession();

  try {
    const result = await session.withTransaction(async () => {
      // Initialize missing counters for legacy users.
      await UserModel.updateOne(
        {
          _id: userId,
          monitorCount: { $exists: false },
        },
        {
          $set: { monitorCount: 0 },
        },
        { session }
      );

      // Atomically reserve one monitor slot.
      const reservation = await UserModel.updateOne(
        {
          _id: userId,
          monitorCount: {
            $gte: 0,
            $lt: MAX_MONITORS,
          },
        },
        {
          $inc: { monitorCount: 1 },
        },
        { session }
      );

      if (reservation.modifiedCount !== 1) {
        const userExists = await UserModel.exists({
          _id: userId,
        }).session(session);

        if (!userExists) {
          throw new AppError(
            "USER_NOT_FOUND",
            "User not found",
            401
          );
        }

        throw new AppError(
          "MONITOR_LIMIT_REACHED",
          "You can create a maximum of 10 monitors",
          409
        );
      }

      const [monitor] = await MonitorModel.create(
        [
          {
            ownerId: userId,
            name: data.name,
            url: destination.url,
            method: data.method,
            expectedStatuses: data.expectedStatuses,
            encryptedHeaders,
            encryptedBody,
            status: "ACTIVE",
            configVersion: 1,
            nextCheckAt: new Date(
              Date.now() + CHECK_INTERVAL_MS
            ),
            emailNotificationsEnabled:
  data.emailNotificationsEnabled ?? false,
          },
        ],
        { session }
      );

      return {
        id: monitor._id.toString(),
        name: monitor.name,
        url: monitor.url,
        method: monitor.method,
        expectedStatuses: monitor.expectedStatuses,
        status: monitor.status,
        nextCheckAt: monitor.nextCheckAt,
        createdAt: monitor.createdAt,
      };
    });

    return result;
  } finally {
    await session.endSession();
  }
}
export async function getMonitors(ownerId: string) {
  if (!mongoose.isObjectIdOrHexString(ownerId)) {
    throw new AppError(
      "INVALID_USER",
      "Invalid user identity",
      401
    );
  }

  await connectDB();

  const monitors = await MonitorModel.find({
    ownerId: new mongoose.Types.ObjectId(ownerId),
  })
   .select(
  "_id name url method expectedStatuses status " +
  "lastHealth lastCheckedAt lastHttpStatus " +
  "lastResponseTimeMs lastErrorType " +
  "nextCheckAt createdAt " +
  "consecutiveFailures activeIncidentId"
)
    .sort({ createdAt: -1 })
    .limit(MAX_MONITORS)
    .lean()
    .exec();

  return monitors.map((monitor) => ({
    id: monitor._id.toString(),
    name: monitor.name,
    url: monitor.url,
    method: monitor.method,
    expectedStatuses: monitor.expectedStatuses,
    status: monitor.status,
    lastHealth: monitor.lastHealth,
    lastCheckedAt: monitor.lastCheckedAt,
    lastHttpStatus: monitor.lastHttpStatus,
    lastResponseTimeMs: monitor.lastResponseTimeMs,
    lastErrorType: monitor.lastErrorType,
    consecutiveFailures:
  monitor.consecutiveFailures ?? 0,

activeIncidentId:
  monitor.activeIncidentId?.toString() ?? null,
    nextCheckAt: monitor.nextCheckAt,
    createdAt: monitor.createdAt,
  }));
}

export async function deleteMonitor(
  ownerId: string,
  monitorId: string
) {
  if (!mongoose.Types.ObjectId.isValid(ownerId)) {
    throw new AppError(
      "UNAUTHORIZED",
      "Invalid user",
      401
    );
  }

  if (!mongoose.Types.ObjectId.isValid(monitorId)) {
    throw new AppError(
      "MONITOR_NOT_FOUND",
      "Monitor not found",
      404
    );
  }

  await connectDB();

  const userId = new mongoose.Types.ObjectId(ownerId);
  const id = new mongoose.Types.ObjectId(monitorId);

  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(async () => {

      // ======================================
      // 1. Verify ownership and lock lifecycle
      // ======================================

      const monitor = await MonitorModel
        .findOneAndUpdate(
          {
            _id: id,
            ownerId: userId,

            status: {
              $in: ["ACTIVE", "PAUSED"],
            },

        
          },
          {
            $set: {
              status: "DELETING",
              nextCheckAt: null,
            },
          },
          {
            session,
            returnDocument: "after",
            runValidators: true,
          }
        )
        .select("_id")
        .lean()
        .exec();

      if (!monitor) {
        const existing = await MonitorModel
          .exists({
            _id: id,
            ownerId: userId,
          })
          .session(session);

        if (!existing) {
          throw new AppError(
            "MONITOR_NOT_FOUND",
            "Monitor not found",
            404
          );
        }

        throw new AppError(
          "MONITOR_DELETE_CONFLICT",
          "Monitor cannot be deleted at this time",
          409
        );
      }

      // ======================================
      // 2. Prevent deletion during execution
      // ======================================

      const runningCheck =
        await ScheduledCheckModel
          .exists({
            monitorId: id,
            state: "RUNNING",
          })
          .session(session);

      if (runningCheck) {
        throw new AppError(
          "MONITOR_EXECUTION_IN_PROGRESS",
          "A monitoring check is in progress. Please try again shortly.",
          409
        );
      }

      // ======================================
      // 3. Delete related scheduled checks
      // ======================================

      await ScheduledCheckModel.deleteMany(
        {
          monitorId: id,
        },
        { session }
      );

      // ======================================
      // 4. Delete historical results
      // ======================================

      await CheckResultModel.deleteMany(
        {
          monitorId: id,
        },
        { session }
      );
// Delete all incident history.

await IncidentModel.deleteMany(
  {
    monitorId: id,
  },
  { session }
);

await NotificationModel.deleteMany(
  {
    monitorId: id,
    ownerId: userId,
  },
  { session }
);
      // ======================================
      // 5. Delete the monitor
      // ======================================

      const deletedMonitor =
        await MonitorModel.deleteOne(
          {
            _id: id,
            ownerId: userId,
            status: "DELETING",
          },
          { session }
        );

      if (deletedMonitor.deletedCount !== 1) {
        throw new AppError(
          "MONITOR_DELETE_FAILED",
          "Failed to delete monitor",
          500
        );
      }

      // ======================================
      // 6. Decrement the user's monitor count
      // ======================================

      const userUpdate = await UserModel.updateOne(
        {
          _id: userId,

          monitorCount: {
            $gt: 0,
          },
        },
        {
          $inc: {
            monitorCount: -1,
          },
        },
        { session }
      );

      if (userUpdate.modifiedCount !== 1) {
        throw new AppError(
          "MONITOR_COUNT_UPDATE_FAILED",
          "Failed to update monitor count",
          500
        );
      }

      // ======================================
      // 7. Return successful deletion
      // ======================================

      return {
        id: id.toString(),
        deleted: true,
      };
    });
  } finally {
    await session.endSession();
  }
}


type MonitorAction = "pause" | "resume";

export async function changeMonitorStatus(
  ownerId: string,
  monitorId: string,
  action: MonitorAction
) {
  if (!mongoose.Types.ObjectId.isValid(ownerId)) {
    throw new AppError(
      "UNAUTHORIZED",
      "Invalid user",
      401
    );
  }

  if (!mongoose.Types.ObjectId.isValid(monitorId)) {
    throw new AppError(
      "MONITOR_NOT_FOUND",
      "Monitor not found",
      404
    );
  }

  await connectDB();

  const userId = new mongoose.Types.ObjectId(ownerId);
  const id = new mongoose.Types.ObjectId(monitorId);

  const currentStatus =
    action === "pause" ? "ACTIVE" : "PAUSED";

  const targetStatus =
    action === "pause" ? "PAUSED" : "ACTIVE";

  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(async () => {

      const now = new Date();

      const nextCheckAt =
        action === "resume"
          ? new Date(
              now.getTime() + CHECK_INTERVAL_MS
            )
          : null;

      // ======================================
      // 1. Update monitor lifecycle
      // ======================================

      const monitor = await MonitorModel
  .findOneAndUpdate(
    {
      _id: id,
      ownerId: userId,
      status: currentStatus,
    },
    {
      $set: {
        status: targetStatus,
        nextCheckAt,
        consecutiveFailures: 0,
        firstFailureAt: null,
        firstFailureResultId: null,
        activeIncidentId: null,
        lastProcessedSlotAt: now,
      },
    },
    {
      session,
      returnDocument: "before",
      runValidators: true,
    }
  )
  .select(
    "_id status nextCheckAt activeIncidentId"
  )
  .lean()
  .exec();
      // ======================================
      // 2. Handle missing or unchanged monitor
      // ======================================

      if (!monitor) {
        const existing = await MonitorModel
          .findOne({
            _id: id,
            ownerId: userId,
          })
          .select("_id status nextCheckAt")
          .session(session)
          .lean()
          .exec();

        if (!existing) {
          throw new AppError(
            "MONITOR_NOT_FOUND",
            "Monitor not found",
            404
          );
        }

        if (existing.status === targetStatus) {
          return {
            id: existing._id.toString(),
            status: existing.status,
            nextCheckAt: existing.nextCheckAt,
          };
        }

        throw new AppError(
          "MONITOR_STATUS_CONFLICT",
          "Monitor status cannot be changed",
          409
        );
      }

      // ======================================
      // 3. Check for in-flight execution
      // ======================================

      const runningCheck =
        await ScheduledCheckModel
          .exists({
            monitorId: id,
            state: "RUNNING",
          })
          .session(session);

      if (runningCheck) {
        throw new AppError(
          "MONITOR_EXECUTION_IN_PROGRESS",
          "A monitoring check is in progress. Please try again shortly.",
          409
        );
      }
// Close the active incident without claiming recovery.

if (monitor.activeIncidentId) {
  if (action !== "pause") {
    throw new Error(
      "Paused monitor has an active incident"
    );
  }

  await closeIncident(
    {
      monitorId: id,
      incidentId: monitor.activeIncidentId,
      closedAt: now,
      closureReason: "MONITOR_PAUSED",
    },
    session
  );
}
      // ======================================
      // 4. Invalidate unstarted checks
      // ======================================

      await ScheduledCheckModel.updateMany(
        {
          monitorId: id,
          state: {
            $in: ["PENDING", "CLAIMED"],
          },
        },
        {
          $set: {
            state: "MISSED",
            completedAt: now,
            expiresAt: calculateExpiration(now),
          },
        },
        {
          session,
          runValidators: true,
        }
      );

      // ======================================
      // 5. Return updated monitor
      // ======================================

    return {
  id: monitor._id.toString(),
  status: targetStatus,
  nextCheckAt,
};
    });
  } finally {
    await session.endSession();
  }
}

export async function getMonitorById(
  ownerId: string,
  monitorId: string
) {
  if (!mongoose.isObjectIdOrHexString(ownerId)) {
    throw new AppError(
      "INVALID_USER",
      "Invalid user identity",
      401
    );
  }

  if (!mongoose.isObjectIdOrHexString(monitorId)) {
    return null;
  }

  await connectDB();

  const monitor = await MonitorModel.findOne({
    _id: new mongoose.Types.ObjectId(monitorId),
    ownerId: new mongoose.Types.ObjectId(ownerId),
  })
   .select(
  "_id name url method expectedStatuses status " +
  "lastHealth lastCheckedAt lastHttpStatus " +
  "lastResponseTimeMs lastErrorType " +
  "nextCheckAt createdAt " +
  "consecutiveFailures activeIncidentId emailNotificationsEnabled"
)
    .lean()
    .exec();

  if (!monitor) return null;

  const endpoint = new URL(monitor.url);

  return {
    id: monitor._id.toString(),
    name: monitor.name,
    url: `${endpoint.origin}${endpoint.pathname}`,
    hostname: endpoint.hostname,
    method: monitor.method,
    expectedStatuses: monitor.expectedStatuses,
    status: monitor.status,
    lastHealth: monitor.lastHealth,
    lastCheckedAt: monitor.lastCheckedAt,
    lastHttpStatus: monitor.lastHttpStatus,
    lastResponseTimeMs: monitor.lastResponseTimeMs,
    lastErrorType: monitor.lastErrorType,
    consecutiveFailures:
  monitor.consecutiveFailures ?? 0,
emailNotificationsEnabled:
  monitor.emailNotificationsEnabled === true,
activeIncidentId:
  monitor.activeIncidentId?.toString() ?? null,
    nextCheckAt: monitor.nextCheckAt,
    createdAt: monitor.createdAt,
  };
}