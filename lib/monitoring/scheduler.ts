import mongoose from "mongoose";

import { MonitorModel } from "../../models/monitor";
import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  CHECK_INTERVAL_MS,
  SCHEDULER_BATCH_SIZE,
  MAX_MISSED_SLOTS_PER_MONITOR,
} from "./constants";

import { calculateSchedule } from "./schedule";
import { calculateExpiration } from "./retention";

type ScheduleMonitorResult = {
  scheduled: boolean;
  missedCount: number;
  omittedMissedCount: number;
};

export async function scheduleMonitor(
  monitorId: mongoose.Types.ObjectId,
  now: Date
): Promise<ScheduleMonitorResult> {
  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(async () => {
      const monitor = await MonitorModel.findOne({
        _id: monitorId,
        status: "ACTIVE",
        nextCheckAt: {
          $ne: null,
          $lte: now,
        },
      })
        .select("_id nextCheckAt configVersion")
        .session(session)
        .lean()
        .exec();

      if (!monitor || !monitor.nextCheckAt) {
        return {
          scheduled: false,
          missedCount: 0,
          omittedMissedCount: 0,
        };
      }

      const plan = calculateSchedule(
        monitor.nextCheckAt,
        now
      );

      if (!plan) {
        return {
          scheduled: false,
          missedCount: 0,
          omittedMissedCount: 0,
        };
      }

      // Advance the scheduling cursor conditionally.
      const update = await MonitorModel.updateOne(
        {
          _id: monitor._id,
          status: "ACTIVE",
          configVersion: monitor.configVersion,
          nextCheckAt: monitor.nextCheckAt,
        },
       {
  $set: {
    nextCheckAt: plan.nextCheckAt,
  },
},
        { session }
      );

      if (update.modifiedCount !== 1) {
        return {
          scheduled: false,
          missedCount: 0,
          omittedMissedCount: 0,
        };
      }

      const retainedMissedCount = Math.min(
        plan.missedCount,
        MAX_MISSED_SLOTS_PER_MONITOR
      );

      const omittedMissedCount =
        plan.missedCount - retainedMissedCount;

      const missedChecks = Array.from(
        { length: retainedMissedCount },
        (_, index) => ({
          monitorId: monitor._id,

          scheduledAt: new Date(
            plan.scheduledAt.getTime() -
              (retainedMissedCount - index) *
                CHECK_INTERVAL_MS
          ),

          configVersion: monitor.configVersion,
          state: "MISSED",
          completedAt: now,
          expiresAt: calculateExpiration(now),
        })
      );

      const pendingCheck = {
        monitorId: monitor._id,
        scheduledAt: plan.scheduledAt,
        configVersion: monitor.configVersion,
        state: "PENDING",
      };

      // Validate documents before inserting them.
      const documents = [
        ...missedChecks,
        pendingCheck,
      ].map(
        (check) => new ScheduledCheckModel(check)
      );

      for (const document of documents) {
        await document.validate();
      }

      await ScheduledCheckModel.insertMany(
        documents,
        {
          session,
          ordered: true,
        }
      );

      return {
        scheduled: true,
        missedCount: retainedMissedCount,
        omittedMissedCount,
      };
    });
  } finally {
    await session.endSession();
  }
}

export async function runSchedulerCycle(
  now = new Date()
) {
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid scheduler date");
  }

  const dueMonitors = await MonitorModel.find({
    status: "ACTIVE",
    nextCheckAt: {
      $ne: null,
      $lte: now,
    },
  })
    .select("_id")
    .sort({ nextCheckAt: 1 })
    .limit(SCHEDULER_BATCH_SIZE)
    .lean()
    .exec();

  const summary = {
    dueMonitors: dueMonitors.length,
    scheduledChecks: 0,
    missedChecks: 0,
    omittedMissedChecks: 0,
    skippedMonitors: 0,
    failedMonitors: 0,
  };

  for (const monitor of dueMonitors) {
    try {
      const result = await scheduleMonitor(
        monitor._id,
        now
      );

      if (result.scheduled) {
        summary.scheduledChecks++;
        summary.missedChecks += result.missedCount;
        summary.omittedMissedChecks +=
          result.omittedMissedCount;
      } else {
        summary.skippedMonitors++;
      }
    } catch (error) {
      summary.failedMonitors++;

      console.error("Monitor scheduling failed", {
        monitorId: monitor._id.toString(),
        error:
          error instanceof Error
            ? error.name
            : "UnknownError",
      });
    }
  }

  return summary;
}