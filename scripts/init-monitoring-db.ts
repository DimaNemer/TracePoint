import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";

import { MonitorModel } from "../models/monitor";
import { ScheduledCheckModel } from "../models/scheduled-check";
import { CheckResultModel } from "../models/check-result";
import {
  IncidentModel,
} from "../models/incident";

import {
  WorkerLockModel,
} from "../models/worker-lock";
import {
  NotificationModel,
} from "../models/notification";
import {
  connectDatabase,
} from "../lib/database/connection";
loadEnvConfig(process.cwd());

type IndexKey = Record<string, 1 | -1>;
type IndexOptions = {
  name: string;
  unique?: boolean;
  partialFilterExpression?: Record<
    string,
    { $type: string } | string | number | boolean
  >;
};

function getMongoErrorCode(
  error: unknown
): number | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "number"
  ) {
    return error.code;
  }

  return undefined;
}

async function ensureIndex(
  collectionName: string,
  key: IndexKey,
  options: IndexOptions
) {
  const indexName = options.name ?? collectionName;
  const database = mongoose.connection.db;

  if (!database) {
    throw new Error("MongoDB database is unavailable");
  }

  try {
    await database
      .collection(collectionName)
      .createIndex(key, options);
  } catch (error) {
    console.error(
      `Could not ensure index "${indexName}" on "${collectionName}". ` +
        "An existing index may conflict or duplicate data may need manual review.",
      {
        errorCode: getMongoErrorCode(error),
      }
    );

    throw error;
  }
}

async function ensureAuthenticationIndexes() {
  await ensureIndex(
    "accounts",
    { provider: 1, providerAccountId: 1 },
    {
      name: "provider_1_providerAccountId_1",
      unique: true,
    }
  );
  await ensureIndex(
    "accounts",
    { userId: 1 },
    { name: "userId_1" }
  );
  await ensureIndex(
    "sessions",
    { sessionToken: 1 },
    {
      name: "sessionToken_1",
      unique: true,
    }
  );
  await ensureIndex(
    "users",
    { email: 1 },
    {
      name: "email_1",
      unique: true,
      partialFilterExpression: {
        email: { $type: "string" },
      },
    }
  );
}

async function main() {
  try {
    console.log("Connecting to MongoDB...");

    await connectDatabase();

    console.log("MongoDB connected");
    console.log("Database:", mongoose.connection.name);
    const database = mongoose.connection.db;

    if (!database) {
      throw new Error("MongoDB database is unavailable");
    }

    const models = [
      MonitorModel,
      ScheduledCheckModel,
      CheckResultModel,
      WorkerLockModel,
      IncidentModel,
      NotificationModel,
    ] as const;

    for (const model of models) {
      const collectionName = model.collection.name;
      console.log(
        `\nInitializing ${collectionName}...`
      );

      const collectionExists = await database
        .listCollections(
          { name: collectionName },
          { nameOnly: true }
        )
        .hasNext();

      if (!collectionExists) {
        await model.createCollection();
      }

      try {
        await model.createIndexes();
      } catch (error) {
        console.error(
          `Could not ensure monitoring indexes on "${collectionName}". ` +
            "An existing index may conflict or duplicate data may need manual review.",
          {
            errorCode: getMongoErrorCode(error),
          }
        );

        throw error;
      }

      const indexes = await model.collection.indexes();

      console.table(
        indexes.map((index) => ({
          name: index.name,
          fields: JSON.stringify(index.key),
          unique: index.unique ?? false,
          ttl: index.expireAfterSeconds ?? "N/A",
        }))
      );

      console.log(
        `${model.collection.name} initialized successfully`
      );
    }

    console.log("\nInitializing authentication indexes...");
    await ensureAuthenticationIndexes();
    console.log("Authentication indexes initialized successfully");

    console.log("\nDatabase initialization completed");
  } finally {
    await mongoose.disconnect();

    console.log("MongoDB disconnected");
  }
}

main().catch((error: unknown) => {
  console.error(
    "Database initialization failed:",
    error instanceof Error
      ? error.name
      : "Unknown error"
  );

  process.exitCode = 1;
});