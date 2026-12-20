import mongoose, {
  Schema,
  type InferSchemaType,
} from "mongoose";

export const SCHEDULED_CHECK_STATES = [
  "PENDING",
  "CLAIMED",
  "RUNNING",
  "COMPLETED",
  "MISSED",
  "INTERRUPTED",
] as const;

const scheduledCheckSchema = new Schema(
  {
    monitorId: {
      type: Schema.Types.ObjectId,
      ref: "Monitor",
      required: true,
      immutable: true,
    },

    scheduledAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    state: {
      type: String,
      enum: SCHEDULED_CHECK_STATES,
      default: "PENDING",
      required: true,
    },

    configVersion: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: Number.isInteger,
    },

    claimedBy: {
      type: String,
      default: null,
    },

    claimToken: {
      type: String,
      default: null,
    },

    claimedAt: {
      type: Date,
      default: null,
    },

    leaseExpiresAt: {
      type: Date,
      default: null,
    },

    startedAt: {
      type: Date,
      default: null,
    },

    completedAt: {
      type: Date,
      default: null,
    },

    expiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "scheduledChecks",
  }
);
scheduledCheckSchema.pre("validate", function () {
  const isTerminal =
    this.state === "COMPLETED" ||
    this.state === "MISSED" ||
    this.state === "INTERRUPTED";

  const requiresClaim =
    this.state === "CLAIMED" ||
    this.state === "RUNNING";

  // Active execution requires a valid claim
  if (requiresClaim) {
    if (!this.claimedBy) {
      this.invalidate(
        "claimedBy",
        "An active claim requires a worker ID"
      );
    }

    if (!this.claimToken) {
      this.invalidate(
        "claimToken",
        "An active claim requires a claim token"
      );
    }

    if (!this.claimedAt) {
      this.invalidate(
        "claimedAt",
        "An active claim requires a claim time"
      );
    }

    if (!this.leaseExpiresAt) {
      this.invalidate(
        "leaseExpiresAt",
        "An active claim requires a lease expiration"
      );
    }
  }

  // Lease expiration must follow claim time
  if (
    this.claimedAt &&
    this.leaseExpiresAt &&
    this.leaseExpiresAt <= this.claimedAt
  ) {
    this.invalidate(
      "leaseExpiresAt",
      "Lease expiration must be after claim time"
    );
  }

  // Running and completed checks require a start time
  if (
    (this.state === "RUNNING" ||
      this.state === "COMPLETED") &&
    !this.startedAt
  ) {
    this.invalidate(
      "startedAt",
      "This execution state requires a start time"
    );
  }

  // Terminal checks require completion and expiration
  if (isTerminal) {
    if (!this.completedAt) {
      this.invalidate(
        "completedAt",
        "Terminal checks require a completion time"
      );
    }

    if (!this.expiresAt) {
      this.invalidate(
        "expiresAt",
        "Terminal checks require an expiration date"
      );
    }
  } else {
    if (this.completedAt != null) {
      this.invalidate(
        "completedAt",
        "Unfinished checks cannot have a completion time"
      );
    }

    if (this.expiresAt != null) {
      this.invalidate(
        "expiresAt",
        "Unfinished checks cannot expire"
      );
    }
  }

  // Validate timestamp order
  if (
    this.startedAt &&
    this.completedAt &&
    this.completedAt < this.startedAt
  ) {
    this.invalidate(
      "completedAt",
      "Completion cannot be before execution start"
    );
  }

  if (
    this.completedAt &&
    this.expiresAt &&
    this.expiresAt <= this.completedAt
  ) {
    this.invalidate(
      "expiresAt",
      "Expiration must be after completion"
    );
  }
});
// Prevent duplicate checks for the same monitor and time.
scheduledCheckSchema.index(
  {
    monitorId: 1,
    scheduledAt: 1,
  },
  {
    unique: true,
  }
);

// Efficiently find checks waiting for execution.
scheduledCheckSchema.index({
  state: 1,
  scheduledAt: 1,
});

// Efficiently find expired worker leases.
scheduledCheckSchema.index({
  state: 1,
  leaseExpiresAt: 1,
});

// Automatically remove expired terminal records.
scheduledCheckSchema.index(
  {
    expiresAt: 1,
  },
  {
    expireAfterSeconds: 0,
  }
);

export type ScheduledCheck = InferSchemaType<
  typeof scheduledCheckSchema
>;

export const ScheduledCheckModel =
  (mongoose.models.ScheduledCheck as
    | mongoose.Model<ScheduledCheck>
    | undefined) ??
  mongoose.model<ScheduledCheck>(
    "ScheduledCheck",
    scheduledCheckSchema
  );