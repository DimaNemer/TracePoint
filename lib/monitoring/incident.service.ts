import {
  type ClientSession,
  type Types,
} from "mongoose";

import {
  IncidentModel,
} from "../../models/incident";

import {
  enqueueIncidentNotification,
} from "./notification-enqueue";

type OpenIncidentInput = {
  monitorId: Types.ObjectId;
  firstFailureAt: Date;
  confirmedAt: Date;
  firstFailureResultId: Types.ObjectId | null;
  triggerResultId: Types.ObjectId;
};

type ResolveIncidentInput = {
  monitorId: Types.ObjectId;
  incidentId: Types.ObjectId;
  resolvedAt: Date;
  recoveryResultId: Types.ObjectId;
};

type CloseIncidentInput = {
  monitorId: Types.ObjectId;
  incidentId: Types.ObjectId;
  closedAt: Date;
  closureReason:
    | "MONITOR_PAUSED"
    | "CONFIG_CHANGED";
};

function validateDate(value: Date): void {
  if (
    !(value instanceof Date) ||
    !Number.isFinite(value.getTime())
  ) {
    throw new Error("Invalid incident date");
  }
}

function assertTransaction(
  session: ClientSession
): void {
  if (!session.inTransaction()) {
    throw new Error(
      "Incident operation requires a transaction"
    );
  }
}

export async function openIncident(
  input: OpenIncidentInput,
  session: ClientSession
): Promise<Types.ObjectId> {
  assertTransaction(session);

  validateDate(input.firstFailureAt);
  validateDate(input.confirmedAt);

  if (
    input.confirmedAt < input.firstFailureAt
  ) {
    throw new Error(
      "Invalid incident confirmation time"
    );
  }

  const [incident] =
    await IncidentModel.create(
      [
        {
          ...input,
          status: "OPEN",
          resolvedAt: null,
          closedAt: null,
          closureReason: null,
          recoveryResultId: null,
        },
      ],
      { session }
    );
await enqueueIncidentNotification(
  {
    monitorId: input.monitorId,

    incidentId: incident._id,

    kind: "INCIDENT_OPENED",

    occurredAt: input.confirmedAt,
  },
  session
);
  return incident._id;
}

export async function resolveIncident(
  input: ResolveIncidentInput,
  session: ClientSession
): Promise<void> {
  assertTransaction(session);

  validateDate(input.resolvedAt);

  const result =
    await IncidentModel.updateOne(
      {
        _id: input.incidentId,
        monitorId: input.monitorId,
        status: "OPEN",
        confirmedAt: {
          $lte: input.resolvedAt,
        },
      },
      {
        $set: {
          status: "RESOLVED",
          resolvedAt: input.resolvedAt,
          recoveryResultId:
            input.recoveryResultId,
          closedAt: null,
          closureReason: null,
        },
      },
      {
        session,
        runValidators: true,
      }
    );

  if (result.modifiedCount !== 1) {
    throw new Error(
      "Incident resolution conflict"
    );
  }
  await enqueueIncidentNotification(
  {
    monitorId: input.monitorId,

    incidentId: input.incidentId,

    kind: "INCIDENT_RESOLVED",

    occurredAt: input.resolvedAt,
  },
  session
);
}

export async function closeIncident(
  input: CloseIncidentInput,
  session: ClientSession
): Promise<void> {
  assertTransaction(session);

  validateDate(input.closedAt);

  if (
    input.closureReason !== "MONITOR_PAUSED" &&
    input.closureReason !== "CONFIG_CHANGED"
  ) {
    throw new Error(
      "Invalid incident closure reason"
    );
  }

  const result =
    await IncidentModel.updateOne(
      {
        _id: input.incidentId,
        monitorId: input.monitorId,
        status: "OPEN",
        confirmedAt: {
          $lte: input.closedAt,
        },
      },
      {
        $set: {
          status: "CLOSED_UNVERIFIED",
          closedAt: input.closedAt,
          closureReason: input.closureReason,
          resolvedAt: null,
          recoveryResultId: null,
        },
      },
      {
        session,
        runValidators: true,
      }
    );

  if (result.modifiedCount !== 1) {
    throw new Error(
      "Incident closure conflict"
    );
  }
}