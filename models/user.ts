import mongoose, {
  Schema,
  type InferSchemaType,
} from "mongoose";

const userSchema = new Schema(
  {
    email: {
      type: String,
      default: null,
    },

    emailVerified: {
      type: Date,
      default: null,
    },

    notificationVerifiedEmail: {
      type: String,
      default: null,
    },

    notificationEmailVerifiedAt: {
      type: Date,
      default: null,
    },

    monitorCount: {
      type: Number,
      default: 0,
      min: 0,
      max: 10,
      required: true,
      validate: {
        validator: Number.isInteger,
        message: "Monitor count must be an integer",
      },
    },
  },
  {
    collection: "users",
    timestamps: true,
  }
);

export type User = InferSchemaType<
  typeof userSchema
>;

export const UserModel =
  (mongoose.models.User as mongoose.Model<User>) ||
  mongoose.model<User>("User", userSchema);