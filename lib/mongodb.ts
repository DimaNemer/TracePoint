import "server-only";

import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("MONGODB_URI is missing");
}

const globalForMongo = globalThis as typeof globalThis & {
  _mongoClient?: MongoClient;
  _mongoConnectionPromise?: Promise<MongoClient>;
};

const mongoClient =
  globalForMongo._mongoClient ??
  new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000,
  });

globalForMongo._mongoClient = mongoClient;

export async function connectMongoClient(): Promise<MongoClient> {
  const connectionPromise =
    globalForMongo._mongoConnectionPromise ??
    (globalForMongo._mongoConnectionPromise =
      mongoClient.connect());

  try {
    return await connectionPromise;
  } finally {
    if (
      globalForMongo._mongoConnectionPromise ===
      connectionPromise
    ) {
      globalForMongo._mongoConnectionPromise = undefined;
    }
  }
}

export default mongoClient;