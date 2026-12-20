import mongoose from "mongoose";

import { connectDatabase } from "../database/connection";

import { MonitorModel } from "../../models/monitor";
import { IncidentModel } from "../../models/incident";
import { CheckResultModel } from "../../models/check-result";

import { AppError } from "../errors";

import {
  workspaceIncidentQuerySchema,
  type WorkspaceIncidentQuery,
} from "../validation/history";

async function getOwnedMonitors(ownerId: string) {
  if (!mongoose.isObjectIdOrHexString(ownerId)) {
    throw new AppError(
      "INVALID_USER",
      "Invalid user",
      401
    );
  }

  await connectDatabase();

  return MonitorModel.find({
    ownerId: new mongoose.Types.ObjectId(ownerId),
    status: {
      $in: ["ACTIVE", "PAUSED"],
    },
  })
    .select("_id name")
    .lean()
    .exec();
}

// Workspace-wide incident history

export async function getWorkspaceIncidents(
  ownerId: string,
  input: WorkspaceIncidentQuery
) {
  const query =
    workspaceIncidentQuerySchema.parse(input);

  const monitors = await getOwnedMonitors(ownerId);
if (monitors.length === 0) {
  return {
    items: [],

    pagination: {
      hasMore: false,
      nextCursor: null,
    },
  };
}
  const monitorIds = monitors.map(
    (monitor) => monitor._id
  );

  const monitorNames = new Map(
    monitors.map((monitor) => [
      monitor._id.toString(),
      monitor.name,
    ])
  );

  const cursor = query.cursor
    ? query.cursor.split("_")
    : null;

  const incidents = await IncidentModel.find({
    monitorId: {
      $in: monitorIds,
    },

    ...(query.status
      ? { status: query.status }
      : {}),

    ...(cursor
      ? {
          $or: [
            {
              confirmedAt: {
                $lt: new Date(cursor[0]),
              },
            },
            {
              confirmedAt: new Date(cursor[0]),
              _id: {
                $lt: new mongoose.Types.ObjectId(
                  cursor[1]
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

  const hasMore = incidents.length > query.limit;

  const page = incidents.slice(0, query.limit);

  const last = page.at(-1);

  return {
    items: page.map((incident) => ({
      id: incident._id.toString(),

      monitorId: incident.monitorId.toString(),

      monitorName:
        monitorNames.get(
          incident.monitorId.toString()
        ) ?? "Monitor",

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

// Recent monitoring activity

export async function getRecentWorkspaceChecks(
  ownerId: string
) {
  const monitors = await getOwnedMonitors(ownerId);
if (monitors.length === 0) {
  return [];
}
  const monitorIds = monitors.map(
    (monitor) => monitor._id
  );

  const monitorNames = new Map(
    monitors.map((monitor) => [
      monitor._id.toString(),
      monitor.name,
    ])
  );

  const checks = await CheckResultModel.find({
    monitorId: {
      $in: monitorIds,
    },

    expiresAt: {
      $gt: new Date(),
    },
  })
    .select(
      "_id monitorId scheduledAt completedAt " +
      "health outcome httpStatus responseTimeMs"
    )
    .sort({
      scheduledAt: -1,
      _id: -1,
    })
    .limit(5)
    .lean()
    .exec();

  return checks.map((check) => ({
    id: check._id.toString(),

    monitorId: check.monitorId.toString(),

    monitorName:
      monitorNames.get(
        check.monitorId.toString()
      ) ?? "Monitor",

    scheduledAt:
      check.scheduledAt.toISOString(),

    completedAt:
      check.completedAt.toISOString(),

    health: check.health,

    outcome: check.outcome,

    httpStatus: check.httpStatus,

    responseTimeMs: check.responseTimeMs,
  }));
}