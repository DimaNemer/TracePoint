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

async function main() {


  try {
    console.log("Connecting to MongoDB...");

   await connectDatabase();

    console.log("MongoDB connected");
    console.log("Database:", mongoose.connection.name);
const models = [
  MonitorModel,
  ScheduledCheckModel,
  CheckResultModel,
  WorkerLockModel,
  IncidentModel,
  NotificationModel,
] as const;

    for (const model of models) {
      console.log(
        `\nInitializing ${model.collection.name}...`
      );

      await model.createCollection();

      await model.createIndexes();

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