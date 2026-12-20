import type {
  ClientSession,
  Types,
} from "mongoose";

import {
  MonitorModel,
} from "../../models/monitor";

import {
  NotificationModel,
  type Notification,
} from "../../models/notification";

const DELIVERY_WINDOW_MS =
  12 * 60 * 60 * 1000;

type EnqueueInput = {
  monitorId: Types.ObjectId;
  incidentId: Types.ObjectId;
  kind: Notification["kind"];
  occurredAt: Date;
};

export async function enqueueIncidentNotification(
  input: EnqueueInput,
  session: ClientSession
) {
  if (!session.inTransaction()) {
    throw new Error(
      "Notification enqueue requires a transaction"
    );
  }

  const monitor = await MonitorModel.findOne({
    _id: input.monitorId,

    emailNotificationsEnabled: true,
  })
    .select("_id ownerId name")
    .session(session)
    .lean()
    .exec();

  if (!monitor) {
    return;
  }

  const now = new Date();

  // Avoid notifying users about very old incident
  // events discovered after prolonged downtime.

  if (
    now.getTime() -
      input.occurredAt.getTime() >
    DELIVERY_WINDOW_MS
  ) {
    return;
  }

  await NotificationModel.create(
    [
      {
        ownerId: monitor.ownerId,

        monitorId: monitor._id,

        incidentId: input.incidentId,

        kind: input.kind,

        monitorName: monitor.name,

        occurredAt: input.occurredAt,

        state: "PENDING",

        attempts: 0,

        nextAttemptAt: now,

        deliveryDeadlineAt: new Date(
          now.getTime() + DELIVERY_WINDOW_MS
        ),
      },
    ],
    { session }
  );
}