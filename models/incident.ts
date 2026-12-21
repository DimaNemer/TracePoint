import {
  Schema,
  model,
  models,
  type InferSchemaType,
  type Model,
} from "mongoose";

const incidentSchema = new Schema(
  {
    monitorId: {
      type: Schema.Types.ObjectId,
      ref: "Monitor",
      required: true,
      immutable: true,
    },

    status: {
      type: String,
      enum: [
        "OPEN",
        "RESOLVED",
        "CLOSED_UNVERIFIED",
      ],
      required: true,
      default: "OPEN",
    },

    firstFailureAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    confirmedAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    resolvedAt: {
      type: Date,
      default: null,
    },

    closedAt: {
      type: Date,
      default: null,
    },

    closureReason: {
      type: String,
      enum: [
        "MONITOR_PAUSED",
        "CONFIG_CHANGED",
      ],
      default: null,
    },

    firstFailureResultId: {
      type: Schema.Types.ObjectId,
      ref: "CheckResult",
      default: null,
      immutable: true,
    },

    triggerResultId: {
      type: Schema.Types.ObjectId,
      ref: "CheckResult",
      required: true,
      immutable: true,
    },

    recoveryResultId: {
      type: Schema.Types.ObjectId,
      ref: "CheckResult",
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "incidents",
  }
);

incidentSchema.index({
  monitorId: 1,
  confirmedAt: -1,
  _id: -1,
});
incidentSchema.index(
  {
    monitorId: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      status: "OPEN",
    },
  }
);



  incidentSchema.pre("validate", function () {
  if (this.confirmedAt < this.firstFailureAt) {
    this.invalidate(
      "confirmedAt",
      "Confirmation cannot precede the first failure"
    );
  }

  if (this.status === "OPEN") {
    if (
      this.resolvedAt != null ||
      this.closedAt != null ||
      this.closureReason != null ||
      this.recoveryResultId != null
    ) {
      this.invalidate(
        "status",
        "Open incidents cannot contain closure information"
      );
    }
  }

  if (this.status === "RESOLVED") {
    if (
      !this.resolvedAt ||
      this.resolvedAt < this.confirmedAt ||
      !this.recoveryResultId ||
      this.closedAt != null ||
      this.closureReason != null
    ) {
      this.invalidate(
        "status",
        "Invalid resolved incident"
      );
    }
  }

  if (this.status === "CLOSED_UNVERIFIED") {
    if (
      !this.closedAt ||
      this.closedAt < this.confirmedAt ||
      !this.closureReason ||
      this.resolvedAt != null ||
      this.recoveryResultId != null
    ) {
      this.invalidate(
        "status",
        "Invalid unverified incident closure"
      );
    }
  }
});

export type Incident = InferSchemaType<
  typeof incidentSchema
>;

export const IncidentModel =
  (models.Incident as Model<Incident>) ||
  model<Incident>("Incident", incidentSchema);