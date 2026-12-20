import mongoose from "mongoose";

import { connectDatabase } from "../database/connection";
import { MonitorModel } from "../../models/monitor";
import { CheckResultModel } from "../../models/check-result";
import { AppError } from "../errors";
import { IncidentModel } from "../../models/incident";

import type {
  IncidentHistoryQuery,
} from "../validation/history";
import type { HistoryQuery } from "../validation/history";

export async function requireOwnedMonitor(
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
    throw new AppError(
      "MONITOR_NOT_FOUND",
      "Monitor not found",
      404
    );
  }

  await connectDatabase();

  const monitor = await MonitorModel.findOne({
    _id: new mongoose.Types.ObjectId(monitorId),
    ownerId: new mongoose.Types.ObjectId(ownerId),
    status: { $in: ["ACTIVE", "PAUSED"] },
  })
    .select("_id name status")
    .lean()
    .exec();

  if (!monitor) {
    throw new AppError(
      "MONITOR_NOT_FOUND",
      "Monitor not found",
      404
    );
  }

  return monitor;
}

export async function getCheckHistory(
  ownerId: string,
  monitorId: string,
  query: HistoryQuery
) {
  const monitor = await requireOwnedMonitor(
    ownerId,
    monitorId
  );

  const results = await CheckResultModel.find({
    monitorId: monitor._id,

    expiresAt: {
      $gt: new Date(),
    },

    ...(query.cursor
      ? {
          scheduledAt: {
            $lt: new Date(query.cursor),
          },
        }
      : {}),
 })
  .select(
    "_id monitorId scheduledAt startedAt " +
    "completedAt configVersion outcome health " +
    "httpStatus responseTimeMs errorCode"
  )
  .sort({ scheduledAt: -1 })
  .limit(query.limit + 1)
  .lean()
  .exec();
  const hasMore = results.length > query.limit;

  const page = results.slice(0, query.limit);

  return {
    items: page.map((result) => ({
      id: result._id.toString(),
      monitorId: result.monitorId.toString(),
      scheduledAt: result.scheduledAt.toISOString(),
      startedAt: result.startedAt.toISOString(),
      completedAt: result.completedAt.toISOString(),
      configVersion: result.configVersion,
      outcome: result.outcome,
      health: result.health,
      httpStatus: result.httpStatus,
      responseTimeMs: result.responseTimeMs,
      errorCode: result.errorCode,
    })),

    pagination: {
      hasMore,
      nextCursor: hasMore
        ? page[page.length - 1].scheduledAt.toISOString()
        : null,
    },
  };
}
export async function getIncidentHistory(
  ownerId: string,
  monitorId: string,
  query: IncidentHistoryQuery
) {
  const monitor = await requireOwnedMonitor(
    ownerId,
    monitorId
  );

  const [cursorDate, cursorId] =
    query.cursor?.split("_") ?? [];

  const incidents = await IncidentModel.find({
    monitorId: monitor._id,

    ...(cursorDate && cursorId
      ? {
          $or: [
            {
              confirmedAt: {
                $lt: new Date(cursorDate),
              },
            },
            {
              confirmedAt: new Date(cursorDate),
              _id: {
                $lt: new mongoose.Types.ObjectId(
                  cursorId
                ),
              },
            },
          ],
        }
      : {}),
})
  .select(
    "_id monitorId status firstFailureAt " +
    "confirmedAt resolvedAt closedAt closureReason"
  )
  .sort({
    confirmedAt: -1,
    _id: -1,
  })
  .limit(query.limit + 1)
  .lean()
  .exec();

  const hasMore =
    incidents.length > query.limit;

  const page = incidents.slice(0, query.limit);

  const last = page[page.length - 1];

  return {
    items: page.map((incident) => ({
      id: incident._id.toString(),
      monitorId: incident.monitorId.toString(),

      status: incident.status,

      firstFailureAt:
        incident.firstFailureAt.toISOString(),

      confirmedAt:
        incident.confirmedAt.toISOString(),

      resolvedAt:
        incident.resolvedAt?.toISOString() ?? null,

      closedAt:
        incident.closedAt?.toISOString() ?? null,

      closureReason:
        incident.closureReason ?? null,
    })),

    pagination: {
      hasMore,

      nextCursor:
        hasMore && last
          ? `${last.confirmedAt.toISOString()}_${last._id.toString()}`
          : null,
    },
  };
}