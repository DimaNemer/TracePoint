import mongoose, {
  Schema,
  type InferSchemaType,
} from "mongoose";

export const NOTIFICATION_KINDS = [
  "INCIDENT_OPENED",
  "INCIDENT_RESOLVED",
] as const;

export const NOTIFICATION_STATES = [
  "PENDING",
  "CLAIMED",
  "SENT",
  "FAILED",
  "SKIPPED",
] as const;

const notificationSchema = new Schema(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    monitorId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    incidentId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    kind: {
      type: String,
      enum: NOTIFICATION_KINDS,
      required: true,
      immutable: true,
    },

    monitorName: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },

    occurredAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    state: {
      type: String,
      enum: NOTIFICATION_STATES,
      default: "PENDING",
      required: true,
    },

    attempts: {
      type: Number,
      default: 0,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },

    nextAttemptAt: {
      type: Date,
      default: Date.now,
    },

    claimToken: {
      type: String,
      default: null,
      select: false,
    },

    leaseExpiresAt: {
      type: Date,
      default: null,
    },

    recipient: {
      type: String,
      default: null,
      select: false,
    },

    sentAt: {
      type: Date,
      default: null,
    },

    lastErrorCode: {
      type: String,
      default: null,
    },

    deliveryDeadlineAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    expiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "notifications",
  }
);

// Prevent duplicate notifications for the same incident event.
notificationSchema.index(
  {
    incidentId: 1,
    kind: 1,
  },
  {
    unique: true,
  }
);

// Find pending notifications efficiently.
notificationSchema.index({
  state: 1,
  nextAttemptAt: 1,
});

// Recover abandoned notification claims.
notificationSchema.index({
  state: 1,
  leaseExpiresAt: 1,
});

// Automatically remove expired notification records.
notificationSchema.index(
  {
    expiresAt: 1,
  },
  {
    expireAfterSeconds: 0,
  }
);

export type Notification =
  InferSchemaType<typeof notificationSchema>;

export const NotificationModel =
  (mongoose.models.Notification as
    | mongoose.Model<Notification>
    | undefined) ??
  mongoose.model<Notification>(
    "Notification",
    notificationSchema
  );