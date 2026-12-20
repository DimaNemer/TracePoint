import mongoose, {
  Schema,
  type InferSchemaType,
} from "mongoose";

export const CHECK_OUTCOMES = [
  "HTTP_RESPONSE",
  "TIMEOUT",
  "NETWORK_ERROR",
] as const;

export const CHECK_HEALTH_STATES = [
  "HEALTHY",
  "UNHEALTHY",
] as const;

export const CHECK_ERROR_CODES = [
  "REQUEST_TIMEOUT",
  "DNS_FAILURE",
  "CONNECTION_REFUSED",
  "CONNECTION_RESET",
  "TLS_ERROR",
  "UNKNOWN_NETWORK_ERROR",
] as const;

const checkResultSchema = new Schema(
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

    configVersion: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: Number.isInteger,
    },

    outcome: {
      type: String,
      enum: CHECK_OUTCOMES,
      required: true,
    },

    health: {
      type: String,
      enum: CHECK_HEALTH_STATES,
      required: true,
    },

    httpStatus: {
      type: Number,
      min: 100,
      max: 599,
      default: null,
      validate: {
        validator: (value: number | null) =>
          value === null || Number.isInteger(value),
        message: "HTTP status must be an integer",
      },
    },

    responseTimeMs: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },

    errorCode: {
      type: String,
      enum: CHECK_ERROR_CODES,
      default: null,
    },

    startedAt: {
      type: Date,
      required: true,
    },

    completedAt: {
      type: Date,
      required: true,
    },

    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: {
      createdAt: true,
      updatedAt: false,
    },
    collection: "checkResults",
  }
);
checkResultSchema.pre("validate", function () {
  // Validate execution timestamps
  if (this.completedAt < this.startedAt) {
    this.invalidate(
      "completedAt",
      "Completion time cannot be before start time"
    );
  }

  // Validate retention date
  if (this.expiresAt <= this.completedAt) {
    this.invalidate(
      "expiresAt",
      "Expiration must be after completion"
    );
  }

  // Validate HTTP responses
  if (this.outcome === "HTTP_RESPONSE") {
    if (this.httpStatus == null) {
      this.invalidate(
        "httpStatus",
        "HTTP responses require a status code"
      );
    }

    if (this.errorCode != null) {
      this.invalidate(
        "errorCode",
        "HTTP responses cannot contain a network error"
      );
    }
  }

  // Validate timeout and network failures
  if (
    this.outcome === "TIMEOUT" ||
    this.outcome === "NETWORK_ERROR"
  ) {
    if (this.health !== "UNHEALTHY") {
      this.invalidate(
        "health",
        "Failed requests must be unhealthy"
      );
    }

    if (this.httpStatus != null) {
      this.invalidate(
        "httpStatus",
        "Failed requests cannot contain an HTTP status"
      );
    }
  }

  // Validate timeout error code
  if (
    this.outcome === "TIMEOUT" &&
    this.errorCode !== "REQUEST_TIMEOUT"
  ) {
    this.invalidate(
      "errorCode",
      "Timeout results require REQUEST_TIMEOUT"
    );
  }

  // Validate network error code
  if (this.outcome === "NETWORK_ERROR") {
    if (
      this.errorCode == null ||
      this.errorCode === "REQUEST_TIMEOUT"
    ) {
      this.invalidate(
        "errorCode",
        "Network errors require a valid network error code"
      );
    }
  }
});
// Prevent duplicate results for the same scheduled slot.
// Also supports monitor-specific history queries.
checkResultSchema.index(
  {
    monitorId: 1,
    scheduledAt: -1,
  },
  {
    unique: true,
  }
);

// Automatically remove expired monitoring results.
checkResultSchema.index(
  {
    expiresAt: 1,
  },
  {
    expireAfterSeconds: 0,
  }
);

export type CheckResult = InferSchemaType<
  typeof checkResultSchema
>;

export const CheckResultModel =
  (mongoose.models.CheckResult as
    | mongoose.Model<CheckResult>
    | undefined) ??
  mongoose.model<CheckResult>(
    "CheckResult",
    checkResultSchema
  );