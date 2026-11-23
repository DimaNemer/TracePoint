import "server-only";
import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("MONGODB_URI is missing");
}

const globalForMongo = globalThis as typeof globalThis & {
  _mongoClientPromise?: Promise<MongoClient>;
};

function createClientPromise() {
  const client = new MongoClient(uri!, {
    serverSelectionTimeoutMS: 10000,
  });

  return client.connect();
}

const clientPromise =
  globalForMongo._mongoClientPromise ?? createClientPromise();

if (process.env.NODE_ENV === "development") {
  globalForMongo._mongoClientPromise = clientPromise;
}

export default clientPromise;