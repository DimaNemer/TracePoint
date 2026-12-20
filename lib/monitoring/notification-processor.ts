import { randomUUID } from "node:crypto";

import type { Types } from "mongoose";

import {
  NotificationModel,
} from "../../models/notification";

import {
  MonitorModel,
} from "../../models/monitor";

import {
  UserModel,
} from "../../models/user";

import {
  buildNotificationEmail,
} from "./notification-email";

import {
  EmailDeliveryError,
  type EmailTransport,
} from "./email-transport";

import {
  calculateExpiration,
} from "./retention";

import {
  isNotificationEmailVerified,
} from "../security/notification-email-verification";

const MAX_ATTEMPTS = 5;

const LEASE_DURATION_MS = 60_000;

const BATCH_SIZE = 3;

type Claim = {
  _id: Types.ObjectId;
  claimToken: string;
};

type TerminalState =
  | "SENT"
  | "FAILED"
  | "SKIPPED";

async function finishNotification(
  claim: Claim,
  state: TerminalState,
  errorCode: string | null = null
) {
  const now = new Date();

  const result = await NotificationModel.updateOne(
    {
      _id: claim._id,
      state: "CLAIMED",
      claimToken: claim.claimToken,
    },
    {
      $set: {
        state,

        lastErrorCode: errorCode,

        sentAt:
          state === "SENT" ? now : null,

        nextAttemptAt: null,

        claimToken: null,

        leaseExpiresAt: null,

        recipient: null,

        expiresAt: calculateExpiration(now),
      },
    },
    {
      runValidators: true,
    }
  );

  if (result.matchedCount !== 1) {
    throw new Error(
      "Notification claim is no longer owned"
    );
  }
}

async function retryNotification(
  claim: Claim,
  attempts: number,
  deadline: Date
) {
  const delayMs = Math.min(
    60_000 * 2 ** Math.max(0, attempts - 1),
    15 * 60_000
  );

  const nextAttemptAt = new Date(
    Date.now() + delayMs
  );

  if (
    attempts >= MAX_ATTEMPTS ||
    nextAttemptAt >= deadline
  ) {
    await finishNotification(
      claim,
      "FAILED",
      "RETRY_LIMIT_REACHED"
    );

    return;
  }

  await NotificationModel.updateOne(
    {
      _id: claim._id,
      state: "CLAIMED",
      claimToken: claim.claimToken,
    },
    {
      $set: {
        state: "PENDING",
        nextAttemptAt,
        lastErrorCode: "TEMPORARY_FAILURE",
        claimToken: null,
        leaseExpiresAt: null,
      },
    }
  );
}

async function expireExhaustedNotifications() {
  const now = new Date();

  await NotificationModel.updateMany(
    {
      $and: [
        {
          $or: [
            { state: "PENDING" },

            {
              state: "CLAIMED",

              leaseExpiresAt: {
                $lte: now,
              },
            },
          ],
        },

        {
          $or: [
            {
              deliveryDeadlineAt: {
                $lte: now,
              },
            },

            {
              attempts: {
                $gte: MAX_ATTEMPTS,
              },
            },
          ],
        },
      ],
    },
    {
      $set: {
        state: "FAILED",

        lastErrorCode:
          "DELIVERY_WINDOW_OR_ATTEMPTS_EXHAUSTED",

        nextAttemptAt: null,

        claimToken: null,

        leaseExpiresAt: null,

        recipient: null,

        expiresAt:
          calculateExpiration(now),
      },
    }
  );
}

async function claimNextNotification() {
  const now = new Date();

  const claimToken = randomUUID();

  const job =
    await NotificationModel.findOneAndUpdate(
      {
        deliveryDeadlineAt: {
          $gt: now,
        },

        attempts: {
          $lt: MAX_ATTEMPTS,
        },

        $or: [
          {
            state: "PENDING",

            nextAttemptAt: {
              $lte: now,
            },
          },

          {
            state: "CLAIMED",

            leaseExpiresAt: {
              $lte: now,
            },
          },
        ],
      },
      {
        $set: {
          state: "CLAIMED",

          claimToken,

          leaseExpiresAt: new Date(
            now.getTime() + LEASE_DURATION_MS
          ),
        },

        $inc: {
          attempts: 1,
        },
      },
      {
        sort: {
          nextAttemptAt: 1,
          _id: 1,
        },

        returnDocument: "after",

        runValidators: true,
      }
    )
      .select("+recipient")
      .lean()
      .exec();

  if (!job) {
    return null;
  }

  return {
    ...job,
    claimToken,
  };
}

export async function processNextNotification(
  sendEmail: EmailTransport,
  signal: AbortSignal,
  testRecipient?: string
) {
  if (signal.aborted) {
    return false;
  }

  const job = await claimNextNotification();

  if (!job) {
    return false;
  }

  const claim = {
    _id: job._id,
    claimToken: job.claimToken,
  };

  if (signal.aborted) {
    return false;
  }

  // Recheck current preferences before delivery.

  const monitor =
    await MonitorModel.findOne({
      _id: job.monitorId,

      ownerId: job.ownerId,

      status: "ACTIVE",

      emailNotificationsEnabled: true,
    })
      .select("_id")
      .lean()
      .exec();

  if (!monitor) {
    await finishNotification(
      claim,
      "SKIPPED",
      "NOTIFICATIONS_DISABLED"
    );

    return true;
  }

  // Only use the owner's actual account email.

  const user = await UserModel.findById(
    job.ownerId
  )
    .select(
  "email notificationVerifiedEmail notificationEmailVerifiedAt"
)
    .lean()
    .exec();

  const email = user?.email?.trim();

  const validEmail =
    email &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (!validEmail || !email) {
    await finishNotification(
      claim,
      "SKIPPED",
      "RECIPIENT_UNAVAILABLE"
    );

    return true;
  }

const verified = isNotificationEmailVerified(
  email,
  user?.notificationVerifiedEmail,
  user?.notificationEmailVerifiedAt
);

const permittedTestRecipient =
  testRecipient?.trim().toLowerCase();

if (
  !verified ||
  (
    permittedTestRecipient &&
    email.toLowerCase() !== permittedTestRecipient
  )
) {
  await finishNotification(
    claim,
    "SKIPPED",
    "RECIPIENT_NOT_AUTHORIZED"
  );

  return true;
}

  // The destination of an uncertain delivery
  // must remain unchanged during retries.

  if (
    job.recipient &&
    job.recipient !== email
  ) {
    await finishNotification(
      claim,
      "SKIPPED",
      "RECIPIENT_CHANGED"
    );

    return true;
  }

  // Defer recovery messages when their preceding
  // incident opening message is still pending.

  if (job.kind === "INCIDENT_RESOLVED") {
    const opening =
      await NotificationModel.findOne({
        incidentId: job.incidentId,
        kind: "INCIDENT_OPENED",
      })
        .select("state")
        .lean()
        .exec();

    if (
      opening?.state === "PENDING" ||
      opening?.state === "CLAIMED"
    ) {
      await NotificationModel.updateOne(
        {
          _id: claim._id,
          state: "CLAIMED",
          claimToken: claim.claimToken,
        },
        {
          $set: {
            state: "PENDING",

            nextAttemptAt: new Date(
              Date.now() + 60_000
            ),

            claimToken: null,

            leaseExpiresAt: null,
          },

          $inc: {
            attempts: -1,
          },
        }
      );

      return true;
    }
  }

  const reserved =
    await NotificationModel.updateOne(
      {
        _id: claim._id,

        state: "CLAIMED",

        claimToken: claim.claimToken,

        leaseExpiresAt: {
          $gt: new Date(),
        },

        deliveryDeadlineAt: {
          $gt: new Date(),
        },
      },
      {
        $set: {
          recipient: email,
        },
      }
    );

  if (
    reserved.matchedCount !== 1 ||
    signal.aborted
  ) {
    return false;
  }

  const content = buildNotificationEmail({
    kind: job.kind,
    monitorName: job.monitorName,
    occurredAt: job.occurredAt,
  });

  // External delivery is deliberately outside
  // any MongoDB transaction.

  try {
    await sendEmail({
      notificationId: job._id.toString(),

      to: email,

      subject: content.subject,

      text: content.text,

      signal,
    });
  } catch (error) {
    const retryable =
      !(error instanceof EmailDeliveryError) ||
      error.retryable;

    if (retryable) {
      await retryNotification(
        claim,
        job.attempts,
        job.deliveryDeadlineAt
      );
    } else {
      await finishNotification(
        claim,
        "FAILED",
        "PERMANENT_DELIVERY_FAILURE"
      );
    }

    return true;
  }

  // This is intentionally outside the delivery catch.
  // If persistence fails after sending, the same
  // idempotency key will be reused during recovery.

  await finishNotification(
    claim,
    "SENT"
  );

  return true;
}

export async function runNotificationCycle(
  sendEmail: EmailTransport,
  signal: AbortSignal,
  testRecipient?: string
) {
  if (signal.aborted) {
    return 0;
  }

  await expireExhaustedNotifications();

  let processed = 0;

  while (
    processed < BATCH_SIZE &&
    !signal.aborted
  ) {
    const processedJob =
      await processNextNotification(
        sendEmail,
        signal,
        testRecipient
      );

    if (!processedJob) {
      break;
    }

    processed++;
  }

  return processed;
}