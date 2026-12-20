import mongoose from "mongoose";

const globalForMongoose = globalThis as typeof globalThis & {
  _mongoosePromise?: Promise<typeof mongoose>;
};

export async function connectDatabase(): Promise<typeof mongoose> {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error("MONGODB_URI is missing");
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (!globalForMongoose._mongoosePromise) {
    globalForMongoose._mongoosePromise = mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
      autoIndex: false,
      autoCreate: false,
    });
  }

  const connectionPromise =
    globalForMongoose._mongoosePromise;

  try {
    return await connectionPromise;
  } finally {
    if (
      globalForMongoose._mongoosePromise ===
      connectionPromise
    ) {
      globalForMongoose._mongoosePromise = undefined;
    }
  }
}