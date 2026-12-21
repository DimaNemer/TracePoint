import "server-only";

import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("MONGODB_URI is missing");
}

const globalForMongo = globalThis as typeof globalThis & {
  _mongoClient?: MongoClient;
};

const mongoClient =
  globalForMongo._mongoClient ??
  new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000,
  });

if (process.env.NODE_ENV === "development") {
  globalForMongo._mongoClient = mongoClient;
}

export default mongoClient;