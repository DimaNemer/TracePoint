import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  const { default: mongoose } =
    await import("mongoose");

  const { connectDatabase } =
    await import("../lib/database/connection");

  const { MonitorModel } =
    await import("../models/monitor");

  const { IncidentModel } =
    await import("../models/incident");

  const { ScheduledCheckModel } =
    await import("../models/scheduled-check");

  const { CheckResultModel } =
    await import("../models/check-result");

  const { WorkerLockModel } =
    await import("../models/worker-lock");

  const { WORKER_LOCK_ID } =
    await import("../lib/monitoring/constants");

  const apply = process.argv.includes("--apply");

  try {
    await connectDatabase();

    console.log("Database:", mongoose.connection.name);

    if (mongoose.connection.name !== "test") {
  throw new Error(
    "Unexpected database. Initialization aborted."
  );
}
    const lock = await WorkerLockModel
      .findById(WORKER_LOCK_ID)
      .select("+lockToken")
      .lean();

    if (
      lock &&
      (
        lock.ownerId !== null ||
        lock.lockToken !== null
      )
    ) {
      throw new Error(
        "Worker ownership must be released first"
      );
    }

    const existingIncidents =
      await IncidentModel.countDocuments();

    if (existingIncidents > 0) {
      throw new Error(
        "Incident history already exists"
      );
    }

    const unfinished =
      await ScheduledCheckModel.countDocuments({
        state: {
          $in: [
            "PENDING",
            "CLAIMED",
            "RUNNING",
          ],
        },
      });

    if (unfinished > 0) {
      throw new Error(
        "Unfinished scheduled checks exist"
      );
    }

    const monitors = await MonitorModel
      .find({
        lastProcessedSlotAt: null,
        activeIncidentId: null,
       $or: [
  { consecutiveFailures: 0 },
  { consecutiveFailures: { $exists: false } },
],
      })
     .select("_id lastCheckedAt")
      .lean();

    const cutoff = new Date();

    console.log("Mode:", apply ? "APPLY" : "PREVIEW");

    console.log(
      "Monitors to initialize:",
      monitors.length
    );

    let initialized = 0;

    for (const monitor of monitors) {
      const latest = await CheckResultModel
        .findOne({
          monitorId: monitor._id,
        })
        .sort({ scheduledAt: -1 })
        .lean();

        console.log({
  monitorId: monitor._id.toString(),
  hasRetainedResult: latest !== null,
  latestScheduledAt: latest?.scheduledAt ?? null,
  latestHealth: latest?.health ?? null,
});
      if (!apply) {
        continue;
      }

      const result = await MonitorModel.updateOne(
        {
          _id: monitor._id,
          lastProcessedSlotAt: null,
          activeIncidentId: null,
         $or: [
  { consecutiveFailures: 0 },
  { consecutiveFailures: { $exists: false } },
],
        },
        {
          $set: {
            lastProcessedSlotAt: cutoff,
            consecutiveFailures: 0,
            firstFailureAt: null,
            firstFailureResultId: null,

            ...(latest
              ? {
                  lastScheduledAt:
                    latest.scheduledAt,

                  lastCheckedAt:
                    latest.completedAt,

                  lastHealth: latest.health,

                  lastHttpStatus:
                    latest.httpStatus,

                  lastResponseTimeMs:
                    latest.responseTimeMs,

                  lastErrorType:
                    latest.outcome ===
                    "HTTP_RESPONSE"
                      ? null
                      : latest.outcome,
                }
              : monitor.lastCheckedAt == null
  ? {
      lastScheduledAt: null,
    }
  : {}),
          },
        },
        {
          runValidators: true,
        }
      );

      initialized += result.modifiedCount;
    }

    console.log(
      "Initialized monitors:",
      initialized
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(
    "Incident initialization failed:",
    error instanceof Error
      ? error.message
      : "Unknown error"
  );

  process.exitCode = 1;
});