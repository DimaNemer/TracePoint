import mongoose, {
  Schema,
  type InferSchemaType,
  type Model,
} from "mongoose";

const workerLockSchema = new Schema(
  {
    _id: {
      type: String,
      required: true,
    },

    ownerId: {
      type: String,
      default: null,
    },

    lockToken: {
      type: String,
      default: null,
      select: false,
    },

    acquiredAt: {
      type: Date,
      default: null,
    },

    heartbeatAt: {
      type: Date,
      default: null,
    },

    leaseExpiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "workerLocks",
  }
);

export type WorkerLock =
  InferSchemaType<typeof workerLockSchema>;

export const WorkerLockModel =
  (mongoose.models.WorkerLock as
    | Model<WorkerLock>
    | undefined) ??
  mongoose.model<WorkerLock>(
    "WorkerLock",
    workerLockSchema
  );