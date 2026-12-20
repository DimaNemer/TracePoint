import mongoose from "mongoose";
import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";
import {
  MonitorModel,
} from "../../models/monitor";

import {
  processMonitorIncidents,
} from "./incident-processor";

import {
  assertWorkerOwnership,
  type WorkerExecutionContext,
} from "./worker-context";

import {
  throwIfMonitoringCancelled,
} from "./cancellation";

export async function runIncidentCycle(
  context: WorkerExecutionContext
): Promise<void> {
  const monitors = MonitorModel
    .find({
      status: "ACTIVE",
    })
   .select("_id configVersion lastProcessedSlotAt")
    .sort({ _id: 1 })
    .lean()
    .cursor({ batchSize: 50 });

  try {
    for await (const monitor of monitors) {
      throwIfMonitoringCancelled(
        context.signal
      );

      await assertWorkerOwnership(context);

      const nextSlot = await ScheduledCheckModel
  .findOne({
    monitorId: monitor._id,
    configVersion: monitor.configVersion,

    ...(monitor.lastProcessedSlotAt
      ? {
          scheduledAt: {
            $gt: monitor.lastProcessedSlotAt,
          },
        }
      : {}),
  })
  .sort({ scheduledAt: 1 })
  .select("state")
  .lean()
  .exec();

if (
  !nextSlot ||
  nextSlot.state === "PENDING" ||
  nextSlot.state === "CLAIMED" ||
  nextSlot.state === "RUNNING"
) {
  continue;
}

throwIfMonitoringCancelled(context.signal);

      const session =
        await mongoose.startSession();

      try {
        await session.withTransaction(
          async () => {
            throwIfMonitoringCancelled(
              context.signal
            );

            await processMonitorIncidents(
              {
                monitorId: monitor._id,
                configVersion:
                  monitor.configVersion,
              },
              session
            );

            throwIfMonitoringCancelled(
              context.signal
            );
          }
        );
      } finally {
        await session.endSession();
      }
    }
  } finally {
    await monitors.close();
  }
}