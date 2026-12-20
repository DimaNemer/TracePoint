import "server-only";

import mongoose from "mongoose";

import { connectDB } from "@/lib/mongoose";
import { MonitorModel } from "@/models/monitor";

import {
  ScheduledCheckModel,
} from "@/models/scheduled-check";

import {
  updateMonitorSchema,
} from "@/lib/validation/monitor";

import { validatePublicUrl } from "@/lib/security/ssrf";
import { encrypt } from "@/lib/security/encryption";
import { AppError } from "@/lib/errors";

import {
  CHECK_INTERVAL_MS,
} from "@/lib/monitoring/constants";

import {
  calculateExpiration,
} from "@/lib/monitoring/retention";

import {
  closeIncident,
} from "@/lib/monitoring/incident.service";

const BODY_ALLOWED_METHODS = [
  "POST",
  "PUT",
  "PATCH",
];

function validateOwner(ownerId: string) {
  if (!mongoose.isObjectIdOrHexString(ownerId)) {
    throw new AppError(
      "INVALID_USER",
      "Invalid user identity",
      401
    );
  }

  return new mongoose.Types.ObjectId(ownerId);
}

function normalizeStatuses(statuses: number[]) {
  return [...new Set(statuses)].sort(
    (a, b) => a - b
  );
}

// Configuration for the edit form.
// Never return plaintext or encrypted secrets.

export async function getMonitorForEdit(
  ownerId: string,
  monitorId: string
) {
  const userId = validateOwner(ownerId);

  if (!mongoose.isObjectIdOrHexString(monitorId)) {
    return null;
  }

  await connectDB();

  const monitor = await MonitorModel.findOne({
    _id: new mongoose.Types.ObjectId(monitorId),
    ownerId: userId,

    status: {
      $in: ["ACTIVE", "PAUSED"],
    },
  })
    .select("+encryptedHeaders +encryptedBody")
    .lean()
    .exec();

  if (!monitor) {
    return null;
  }

  const endpoint = new URL(monitor.url);

  return {
    id: monitor._id.toString(),

    name: monitor.name,

    endpointDisplay:
      `${endpoint.origin}${endpoint.pathname}`,

    method: monitor.method,

    expectedStatuses: monitor.expectedStatuses,

    status: monitor.status,

    settingsVersion:
      monitor.settingsVersion ?? 1,

    emailNotificationsEnabled:
      monitor.emailNotificationsEnabled === true,

    hasHeaders: monitor.encryptedHeaders != null,

    hasBody: monitor.encryptedBody != null,
  };
}

// Update monitor configuration transactionally.

export async function updateMonitor(
  ownerId: string,
  monitorId: string,
  input: unknown
) {
  const userId = validateOwner(ownerId);

  if (!mongoose.isObjectIdOrHexString(monitorId)) {
    throw new AppError(
      "MONITOR_NOT_FOUND",
      "Monitor not found",
      404
    );
  }

  const data = updateMonitorSchema.parse(input);

  const id = new mongoose.Types.ObjectId(
    monitorId
  );

  await connectDB();

  const owned = await MonitorModel.exists({
    _id: id,
    ownerId: userId,
    status: {
      $in: ["ACTIVE", "PAUSED"],
    },
  });

  if (!owned) {
    throw new AppError(
      "MONITOR_NOT_FOUND",
      "Monitor not found",
      404
    );
  }

  // Perform external DNS validation outside the transaction.

  const destination =
    data.url !== undefined
      ? await validatePublicUrl(data.url)
      : null;

  const replacementHeaders =
    data.headersUpdate.action === "replace"
      ? encrypt(
          JSON.stringify(
            data.headersUpdate.value
          )
        )
      : null;

  const replacementBody =
    data.bodyUpdate.action === "replace"
      ? encrypt(
          JSON.stringify(
            data.bodyUpdate.value
          )
        )
      : null;

  const expectedStatuses =
    normalizeStatuses(data.expectedStatuses);

  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(
      async () => {
        const now = new Date();

        // Acquire the monitor write lock and check
        // that the submitted form is still current.

        const monitor =
          await MonitorModel.findOneAndUpdate(
            {
              _id: id,
              ownerId: userId,

              status: {
                $in: ["ACTIVE", "PAUSED"],
              },

              ...(data.settingsVersion === 1
                ? {
                    $or: [
                      {
                        settingsVersion: 1,
                      },
                      {
                        settingsVersion: {
                          $exists: false,
                        },
                      },
                    ],
                  }
                : {
                    settingsVersion:
                      data.settingsVersion,
                  }),
            },
            {
              $set: {
                settingsVersion:
                  data.settingsVersion + 1,
              },
            },
            {
              session,
              returnDocument: "before",
              runValidators: true,
            }
          )
            .select(
              "+encryptedHeaders +encryptedBody"
            )
            .lean()
            .exec();

        if (!monitor) {
          const existing = await MonitorModel
            .exists({
              _id: id,
              ownerId: userId,
            })
            .session(session);

          if (!existing) {
            throw new AppError(
              "MONITOR_NOT_FOUND",
              "Monitor not found",
              404
            );
          }

          throw new AppError(
            "MONITOR_EDIT_CONFLICT",
            "Monitor settings have changed. Reload the page and try again.",
            409
          );
        }

        const url =
          destination?.url ?? monitor.url;

        const urlChanged = url !== monitor.url;

        // Do not silently forward existing credentials
        // or request data to a different endpoint.

        if (
          urlChanged &&
          (
            (
              monitor.encryptedHeaders != null &&
              data.headersUpdate.action === "keep"
            ) ||
            (
              monitor.encryptedBody != null &&
              data.bodyUpdate.action === "keep"
            )
          )
        ) {
          throw new AppError(
            "SECRET_UPDATE_REQUIRED",
            "Replace or remove stored headers and body when changing the endpoint.",
            400
          );
        }

        const encryptedHeaders =
          data.headersUpdate.action === "keep"
            ? monitor.encryptedHeaders ?? null
            : replacementHeaders;

        const encryptedBody =
          data.bodyUpdate.action === "keep"
            ? monitor.encryptedBody ?? null
            : replacementBody;

        if (
          encryptedBody !== null &&
          !BODY_ALLOWED_METHODS.includes(
            data.method
          )
        ) {
          throw new AppError(
            "INVALID_REQUEST_BODY",
            "Remove the request body before switching to this HTTP method.",
            400
          );
        }

        const previousStatuses =
          normalizeStatuses(
            monitor.expectedStatuses
          );

        const statusesChanged =
          JSON.stringify(previousStatuses) !==
          JSON.stringify(expectedStatuses);

        const configurationChanged =
          urlChanged ||
          monitor.method !== data.method ||
          statusesChanged ||
          encryptedHeaders !==
            (monitor.encryptedHeaders ?? null) ||
          encryptedBody !==
            (monitor.encryptedBody ?? null);

        // A request configuration change must not race
        // with an already-running monitoring request.

        if (configurationChanged) {
          const runningCheck =
            await ScheduledCheckModel.exists({
              monitorId: id,
              state: "RUNNING",
            }).session(session);

          if (runningCheck) {
            throw new AppError(
              "MONITOR_EXECUTION_IN_PROGRESS",
              "A monitoring check is in progress. Please try again shortly.",
              409
            );
          }

          if (monitor.activeIncidentId) {
            await closeIncident(
              {
                monitorId: id,

                incidentId:
                  monitor.activeIncidentId,

                closedAt: now,

                closureReason:
                  "CONFIG_CHANGED",
              },
              session
            );
          }

          await ScheduledCheckModel.updateMany(
            {
              monitorId: id,

              state: {
                $in: ["PENDING", "CLAIMED"],
              },
            },
            {
              $set: {
                state: "MISSED",
                completedAt: now,
                expiresAt:
                  calculateExpiration(now),
              },
            },
            {
              session,
              runValidators: true,
            }
          );
        }

        const configVersion =
          monitor.configVersion +
          (configurationChanged ? 1 : 0);

        const result =
          await MonitorModel.updateOne(
            {
              _id: id,
              ownerId: userId,
            },
            {
              $set: {
                name: data.name,
                url,
                method: data.method,
                expectedStatuses,
                encryptedHeaders,
                encryptedBody,

                emailNotificationsEnabled:
                  data.emailNotificationsEnabled,

                configVersion,

                ...(configurationChanged
                  ? {
                      nextCheckAt:
                        monitor.status === "ACTIVE"
                          ? new Date(
                              now.getTime() +
                                CHECK_INTERVAL_MS
                            )
                          : null,

                      lastHealth: null,
                      lastCheckedAt: null,
                      lastScheduledAt: null,
                      lastHttpStatus: null,
                      lastResponseTimeMs: null,
                      lastErrorType: null,

                      consecutiveFailures: 0,
                      firstFailureAt: null,
                      firstFailureResultId: null,
                      activeIncidentId: null,
                      lastProcessedSlotAt: now,
                    }
                  : {}),
              },
            },
            {
              session,
              runValidators: true,
            }
          );

        if (result.matchedCount !== 1) {
          throw new Error(
            "Monitor update failed"
          );
        }

        return {
          id: id.toString(),

          updated: true,

          configurationChanged,

          configVersion,

          settingsVersion:
            data.settingsVersion + 1,
        };
      }
    );
  } finally {
    await session.endSession();
  }
}