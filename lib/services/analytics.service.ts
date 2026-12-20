import mongoose from "mongoose";

import { connectDatabase } from "../database/connection";
import { MonitorModel } from "../../models/monitor";
import { CheckResultModel } from "../../models/check-result";
import { IncidentModel } from "../../models/incident";
import { AppError } from "../errors";

import { requireOwnedMonitor } from "./history.service";
import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";
export type AnalyticsPeriod = "24h" | "7d" | "30d";

const PERIOD_MS: Record<AnalyticsPeriod, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

type AnalyticsResult = {
  totalChecks: number;
  healthyChecks: number;
  unhealthyChecks: number;
  averageResponseTimeMs: number | null;
};

async function calculateCoverage(
  monitorIds: mongoose.Types.ObjectId[],
  from: Date,
  now: Date
) {
  const results = await ScheduledCheckModel.aggregate<{
    _id: string;
    count: number;
  }>([
    {
      $match: {
        monitorId: { $in: monitorIds },

        scheduledAt: {
          $gte: from,
          $lte: now,
        },

        expiresAt: {
          $gt: now,
        },

        state: {
          $in: [
            "COMPLETED",
            "MISSED",
            "INTERRUPTED",
          ],
        },
      },
    },
    {
      $group: {
        _id: "$state",
        count: { $sum: 1 },
      },
    },
  ]);

  const completed =
    results.find(
      (item) => item._id === "COMPLETED"
    )?.count ?? 0;

  const missed =
    results.find(
      (item) => item._id === "MISSED"
    )?.count ?? 0;

  const interrupted =
    results.find(
      (item) => item._id === "INTERRUPTED"
    )?.count ?? 0;

  const total =
    completed + missed + interrupted;

  return {
    completedSlots: completed,
    missedSlots: missed,
    interruptedSlots: interrupted,

    coveragePercentage:
      total > 0
        ? Number(
            ((completed / total) * 100).toFixed(2)
          )
        : null,
  };
}
async function calculateResponseTrend(
  monitorIds: mongoose.Types.ObjectId[],
  from: Date,
  now: Date,
  period: AnalyticsPeriod
) {
 const unit =
  period === "24h"
    ? "minute"
    : period === "7d"
      ? "hour"
      : "day";

const binSize =
  period === "24h" ? 15 : 1;

  const results = await CheckResultModel.aggregate<{
    _id: Date;
    averageResponseTimeMs: number;
    samples: number;
  }>([
    {
      $match: {
        monitorId: { $in: monitorIds },

        scheduledAt: {
          $gte: from,
          $lte: now,
        },

        expiresAt: {
          $gt: now,
        },

        outcome: "HTTP_RESPONSE",

        responseTimeMs: {
          $ne: null,
        },
      },
    },
    {
      $group: {
        _id: {
       $dateTrunc: {
  date: "$scheduledAt",
  unit,
  binSize,
  timezone: "UTC",
},
        },

        averageResponseTimeMs: {
          $avg: "$responseTimeMs",
        },

        samples: { $sum: 1 },
      },
    },
    {
      $sort: {
        _id: 1,
      },
    },
  ]);

  return results.map((item) => ({
    timestamp: item._id.toISOString(),

    responseTimeMs: Math.round(
      item.averageResponseTimeMs
    ),

    samples: item.samples,
  }));
}
async function calculateAnalytics(
  monitorIds: mongoose.Types.ObjectId[],
  period: AnalyticsPeriod
) {
  const now = new Date();

  const from = new Date(
    now.getTime() - PERIOD_MS[period]
  );

  // Avoid unnecessary database queries when
  // the workspace has no monitors.
  if (monitorIds.length === 0) {
    return {
      period,
      from: from.toISOString(),
      to: now.toISOString(),

      totalChecks: 0,
      healthyChecks: 0,
      unhealthyChecks: 0,

      uptimePercentage: null,
      averageResponseTimeMs: null,

      completedSlots: 0,
      missedSlots: 0,
      interruptedSlots: 0,
      coveragePercentage: null,

      responseTrend: [],
    };
  }

  // Execute independent analytics queries concurrently.
  const [
    [result],
    coverage,
    responseTrend,
  ] = await Promise.all([
    CheckResultModel.aggregate<AnalyticsResult>([
      {
        $match: {
          monitorId: {
            $in: monitorIds,
          },

          scheduledAt: {
            $gte: from,
            $lte: now,
          },

          expiresAt: {
            $gt: now,
          },
        },
      },

      {
        $group: {
          _id: null,

          totalChecks: {
            $sum: 1,
          },

          healthyChecks: {
            $sum: {
              $cond: [
                {
                  $eq: ["$health", "HEALTHY"],
                },
                1,
                0,
              ],
            },
          },

          unhealthyChecks: {
            $sum: {
              $cond: [
                {
                  $eq: ["$health", "UNHEALTHY"],
                },
                1,
                0,
              ],
            },
          },

          averageResponseTimeMs: {
            $avg: {
              $cond: [
                {
                  $eq: [
                    "$outcome",
                    "HTTP_RESPONSE",
                  ],
                },
                "$responseTimeMs",
                null,
              ],
            },
          },
        },
      },
    ]),

    calculateCoverage(
      monitorIds,
      from,
      now
    ),

    calculateResponseTrend(
      monitorIds,
      from,
      now,
      period
    ),
  ]);

  const totalChecks =
    result?.totalChecks ?? 0;

  const healthyChecks =
    result?.healthyChecks ?? 0;

  return {
    period,

    from: from.toISOString(),
    to: now.toISOString(),

    totalChecks,
    healthyChecks,

    unhealthyChecks:
      result?.unhealthyChecks ?? 0,

    uptimePercentage:
      totalChecks > 0
        ? Number(
            (
              (healthyChecks / totalChecks) *
              100
            ).toFixed(2)
          )
        : null,

    averageResponseTimeMs:
      result?.averageResponseTimeMs != null
        ? Math.round(
            result.averageResponseTimeMs
          )
        : null,

    ...coverage,

    responseTrend,
  };
}

export async function getMonitorAnalytics(
  ownerId: string,
  monitorId: string,
  period: AnalyticsPeriod = "24h"
) {
  const monitor = await requireOwnedMonitor(
    ownerId,
    monitorId
  );

  return calculateAnalytics(
    [monitor._id],
    period
  );
}

export async function getDashboardAnalytics(
  ownerId: string,
  period: AnalyticsPeriod = "24h"
) {
  if (!mongoose.isObjectIdOrHexString(ownerId)) {
    throw new AppError(
      "INVALID_USER",
      "Invalid user identity",
      401
    );
  }

  await connectDatabase();

  const monitors = await MonitorModel.find({
    ownerId: new mongoose.Types.ObjectId(ownerId),
    status: { $in: ["ACTIVE", "PAUSED"] },
  })
    .select("_id status lastHealth")
    .lean()
    .exec();

  const monitorIds = monitors.map(
    (monitor) => monitor._id
  );

  const activeMonitors = monitors.filter(
    (monitor) => monitor.status === "ACTIVE"
  );
const [analytics, openIncidents] =
  await Promise.all([
    calculateAnalytics(
      monitorIds,
      period
    ),

    monitorIds.length > 0
      ? IncidentModel.countDocuments({
          monitorId: {
            $in: monitorIds,
          },
          status: "OPEN",
        }).exec()
      : Promise.resolve(0),
  ]);

  return {
    totalMonitors: monitors.length,

    activeMonitors: activeMonitors.length,

    pausedMonitors:
      monitors.length - activeMonitors.length,

    healthyMonitors: activeMonitors.filter(
      (monitor) => monitor.lastHealth === "HEALTHY"
    ).length,

    unhealthyMonitors: activeMonitors.filter(
      (monitor) => monitor.lastHealth === "UNHEALTHY"
    ).length,

    unknownMonitors: activeMonitors.filter(
      (monitor) => monitor.lastHealth == null
    ).length,

    openIncidents,

    ...analytics,
  };
}