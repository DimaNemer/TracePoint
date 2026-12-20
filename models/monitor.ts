import mongoose, { Schema, InferSchemaType } from "mongoose";

const monitorSchema = new Schema(
  {
    // Ownership
    ownerId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    // Configuration
    name: {
      type: String,
      required: true,
      trim: true,
    },

    url: {
      type: String,
      required: true,
      trim: true,
    },

    method: {
      type: String,
      enum: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
      default: "GET",
      required: true,
    },

    expectedStatuses: {
      type: [Number],
      default: () =>
        Array.from({ length: 100 }, (_, i) => 200 + i),
      validate: {
        validator: (values: number[]) =>
          values.length > 0 &&
          values.every(
            (value) =>
              Number.isInteger(value) &&
              value >= 100 &&
              value <= 599
          ),
        message: "Invalid expected HTTP statuses",
      },
    },

    encryptedHeaders: {
      type: String,
      default: null,
      select: false,
    },

    encryptedBody: {
      type: String,
      default: null,
      select: false,
    },

    // Lifecycle and scheduling
    status: {
      type: String,
      enum: ["ACTIVE", "PAUSED", "DELETING"],
      default: "ACTIVE",
      required: true,
    },

    nextCheckAt: {
      type: Date,
      default: null,
    },

    configVersion: {
      type: Number,
      default: 1,
      min: 1,
    },

    // Latest health summary
    lastHealth: {
      type: String,
      enum: ["HEALTHY", "UNHEALTHY"],
      default: null,
    },

    lastCheckedAt: {
      type: Date,
      default: null,
    },

    lastScheduledAt: {
      type: Date,
      default: null,
    },

    lastHttpStatus: {
      type: Number,
      default: null,
    },

    lastResponseTimeMs: {
      type: Number,
      default: null,
      min: 0,
    },

    lastErrorType: {
      type: String,
      enum: ["TIMEOUT", "NETWORK_ERROR"],
      default: null,
    },

    // Incident processing
    firstFailureAt: {
  type: Date,
  default: null,
},

firstFailureResultId: {
  type: Schema.Types.ObjectId,
  ref: "CheckResult",
  default: null,
},
 consecutiveFailures: {
  type: Number,
  default: 0,
  min: 0,
  validate: Number.isSafeInteger,
},

    lastProcessedSlotAt: {
      type: Date,
      default: null,
    },

    activeIncidentId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    settingsVersion: {
  type: Number,
  default: 1,
  min: 1,
  required: true,
  validate: Number.isSafeInteger,
},

emailNotificationsEnabled: {
  type: Boolean,
  default: false,
  required: true,
},
  },
  {
    timestamps: true,
    collection: "monitors",
  }
);

// Indexes
monitorSchema.index({
  ownerId: 1,
  createdAt: -1,
});
monitorSchema.index({ status: 1, nextCheckAt: 1 });

// TypeScript type
export type Monitor = InferSchemaType<typeof monitorSchema>;

// Prevent model recompilation during development
export const MonitorModel =
  (mongoose.models.Monitor as mongoose.Model<Monitor>) ||
  mongoose.model<Monitor>("Monitor", monitorSchema);