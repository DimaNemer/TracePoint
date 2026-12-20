import {
  type ClientSession,
  type Types,
} from "mongoose";

import {
  MonitorModel,
} from "../../models/monitor";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  CheckResultModel,
} from "../../models/check-result";

import {
  evaluateIncident,
} from "./incident-policy";

import {
  openIncident,
  resolveIncident,
} from "./incident.service";

type ProcessIncidentInput = {
  monitorId: Types.ObjectId;
  configVersion: number;
};

const MAX_SLOTS_PER_BATCH = 100;

export async function processMonitorIncidents(
  input: ProcessIncidentInput,
  session: ClientSession
): Promise<number> {
  if (!session.inTransaction()) {
    throw new Error(
      "Incident processing requires a transaction"
    );
  }

  const monitor = await MonitorModel
    .findOneAndUpdate(
      {
        _id: input.monitorId,
        status: "ACTIVE",
        configVersion: input.configVersion,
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
      "_id consecutiveFailures " +
      "firstFailureAt firstFailureResultId " +
      "lastProcessedSlotAt activeIncidentId"
    )
    .lean()
    .exec();

  if (!monitor) {
    return 0;
  }

  let consecutiveFailures =
    monitor.consecutiveFailures ?? 0;

  let firstFailureAt =
    monitor.firstFailureAt ?? null;

  let firstFailureResultId =
    monitor.firstFailureResultId ?? null;

  let activeIncidentId =
    monitor.activeIncidentId ?? null;

  let lastProcessedSlotAt =
    monitor.lastProcessedSlotAt ?? null;

  const slots = await ScheduledCheckModel
    .find({
      monitorId: input.monitorId,
      configVersion: input.configVersion,

      ...(lastProcessedSlotAt
        ? {
            scheduledAt: {
              $gt: lastProcessedSlotAt,
            },
          }
        : {}),
    })
    .sort({ scheduledAt: 1 })
    .limit(MAX_SLOTS_PER_BATCH)
    .session(session)
    .lean()
    .exec();



  let processed = 0;

  for (const slot of slots) {
    // Do not process later slots while an
    // earlier slot remains unresolved.

    if (
      slot.state === "PENDING" ||
      slot.state === "CLAIMED" ||
      slot.state === "RUNNING"
    ) {
      break;
    }

    // These states do not establish
    // failure or recovery.

    if (
      slot.state === "MISSED" ||
      slot.state === "INTERRUPTED"
    ) {
      lastProcessedSlotAt = slot.scheduledAt;

      processed++;

      continue;
    }

    if (slot.state !== "COMPLETED") {
      throw new Error(
        "Unexpected scheduled check state"
      );
    }

    const result = await CheckResultModel
      .findOne({
        monitorId: input.monitorId,
        scheduledAt: slot.scheduledAt,
        configVersion: input.configVersion,
      })
      .session(session)
      .lean()
      .exec();

 if (!result) {
  const hasExpired =
    slot.expiresAt != null &&
    slot.expiresAt.getTime() <= Date.now();

  if (!hasExpired) {
    throw new Error(
      "Completed check result is missing"
    );
  }

  lastProcessedSlotAt = slot.scheduledAt;

  processed++;

  continue;
}

    const decision = evaluateIncident({
      health: result.health,
      consecutiveFailures,
      hasActiveIncident:
        activeIncidentId !== null,
    });

    // Remember the first unhealthy check.

    if (
      result.health === "UNHEALTHY" &&
      consecutiveFailures === 0
    ) {
   firstFailureAt = result.scheduledAt;

      firstFailureResultId = result._id;
    }

    // Open a confirmed incident.

    if (decision.action === "OPEN") {
      if (!firstFailureAt) {
        throw new Error(
          "First failure timestamp is missing"
        );
      }

      activeIncidentId = await openIncident(
        {
          monitorId: input.monitorId,
          firstFailureAt,
       confirmedAt: result.scheduledAt,
          firstFailureResultId,
          triggerResultId: result._id,
        },
        session
      );
    }

    // Resolve an existing incident.

    if (decision.action === "RESOLVE") {
      if (!activeIncidentId) {
        throw new Error(
          "Active incident reference is missing"
        );
      }

      await resolveIncident(
        {
          monitorId: input.monitorId,
          incidentId: activeIncidentId,
         resolvedAt: result.scheduledAt,
          recoveryResultId: result._id,
        },
        session
      );

      activeIncidentId = null;
    }

    // A healthy check resets the sequence.

    if (result.health === "HEALTHY") {
      firstFailureAt = null;

      firstFailureResultId = null;
    }

    consecutiveFailures =
      decision.consecutiveFailures;

    lastProcessedSlotAt = slot.scheduledAt;

    processed++;
  }

  if (processed === 0) {
    return 0;
  }

  const update = await MonitorModel.updateOne(
    {
      _id: input.monitorId,
      status: "ACTIVE",
      configVersion: input.configVersion,
    },
    {
      $set: {
        consecutiveFailures,
        firstFailureAt,
        firstFailureResultId,
        activeIncidentId,
        lastProcessedSlotAt,
      },
    },
    {
      session,
      runValidators: true,
    }
  );

  if (update.matchedCount !== 1) {
    throw new Error(
      "Incident processing monitor conflict"
    );
  }

  return processed;
}