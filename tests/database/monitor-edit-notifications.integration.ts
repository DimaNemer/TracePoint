import {
  beforeAll,
  beforeEach,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import mongoose from "mongoose";

import { MonitorModel } from "../../models/monitor";
import { UserModel } from "../../models/user";
import { IncidentModel } from "../../models/incident";
import { NotificationModel } from "../../models/notification";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  updateMonitor,
  getMonitorForEdit,
} from "../../lib/services/monitor-edit.service";

import {
  openIncident,
  resolveIncident,
} from "../../lib/monitoring/incident.service";

import {
  processNextNotification,
} from "../../lib/monitoring/notification-processor";

import {
  EmailDeliveryError,
  type EmailTransport,
} from "../../lib/monitoring/email-transport";

vi.mock("server-only", () => ({}));

const TEST_DATABASE =
  "tracepoint_notification_test";

const ownerId =
  new mongoose.Types.ObjectId();

const monitorId =
  new mongoose.Types.ObjectId();

const models = [
  UserModel,
  MonitorModel,
  ScheduledCheckModel,
  IncidentModel,
  NotificationModel,
] as const;

const editInput = {
  settingsVersion: 1,
  name: "Updated Monitor",
  method: "GET",
  expectedStatuses: [200],
  emailNotificationsEnabled: true,

  headersUpdate: {
    action: "keep",
  },

  bodyUpdate: {
    action: "keep",
  },
};

function assertTestDatabase() {
  if (
    mongoose.connection.name !== TEST_DATABASE
  ) {
    throw new Error(
      "Refusing to modify a non-test database"
    );
  }
}

async function clearFixtures() {
  assertTestDatabase();

  await NotificationModel.deleteMany({});
  await IncidentModel.deleteMany({});
  await ScheduledCheckModel.deleteMany({});
  await MonitorModel.deleteMany({});
  await UserModel.deleteMany({});
}

beforeAll(async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error("MONGODB_URI is missing");
  }

  await mongoose.connect(uri, {
    dbName: TEST_DATABASE,
    serverSelectionTimeoutMS: 10000,
    autoIndex: false,
    autoCreate: false,
  });

  assertTestDatabase();

  for (const model of models) {
    await model.createCollection();

    await model.createIndexes();
  }
});

beforeEach(async () => {
  await clearFixtures();

  await UserModel.create({
    _id: ownerId,
   email: "owner@example.com",
emailVerified: new Date(),

notificationVerifiedEmail: "owner@example.com",
notificationEmailVerifiedAt: new Date(),
    monitorCount: 1,
  });

  await MonitorModel.create({
    _id: monitorId,
    ownerId,
    name: "Test API",
    url: "https://example.com/health",
    method: "GET",
    expectedStatuses: [200],
    status: "ACTIVE",
    configVersion: 1,
    settingsVersion: 1,
    emailNotificationsEnabled: true,
    lastHealth: "HEALTHY",
    nextCheckAt: new Date(),
  });
});

afterAll(async () => {
  try {
    if (mongoose.connection.readyState === 1) {
      await clearFixtures();
    }
  } finally {
    await mongoose.disconnect();
  }
});

async function createIncident() {
  const session =
    await mongoose.startSession();

  const now = new Date();

  try {
    return await session.withTransaction(
      async () =>
        openIncident(
          {
            monitorId,

            firstFailureAt: new Date(
              now.getTime() - 300_000
            ),

            confirmedAt: now,

            firstFailureResultId: null,

            triggerResultId:
              new mongoose.Types.ObjectId(),
          },
          session
        )
    );
  } finally {
    await session.endSession();
  }
}

describe("Monitor editing integration", () => {
  // Test 1

  it("preserves health when only renaming", async () => {
    const result = await updateMonitor(
      ownerId.toString(),
      monitorId.toString(),
      editInput
    );

    expect(
      result.configurationChanged
    ).toBe(false);

    const monitor =
      await MonitorModel.findById(
        monitorId
      ).lean();

    expect(monitor).toMatchObject({
      name: "Updated Monitor",
      configVersion: 1,
      settingsVersion: 2,
      lastHealth: "HEALTHY",
    });
  });

  // Test 2

  it("rejects stale edit revisions", async () => {
    await updateMonitor(
      ownerId.toString(),
      monitorId.toString(),
      editInput
    );

    await expect(
      updateMonitor(
        ownerId.toString(),
        monitorId.toString(),
        editInput
      )
    ).rejects.toMatchObject({
      code: "MONITOR_EDIT_CONFLICT",
    });
  });

  // Test 3

  it("rejects edits by another owner", async () => {
    const otherOwner =
      new mongoose.Types.ObjectId();

    await expect(
      updateMonitor(
        otherOwner.toString(),
        monitorId.toString(),
        editInput
      )
    ).rejects.toMatchObject({
      code: "MONITOR_NOT_FOUND",
    });
  });

  // Test 4

  it("invalidates pending checks after configuration changes", async () => {
    const check =
      await ScheduledCheckModel.create({
        monitorId,
        scheduledAt: new Date(),
        configVersion: 1,
        state: "PENDING",
      });

    await updateMonitor(
      ownerId.toString(),
      monitorId.toString(),
      {
        ...editInput,
        expectedStatuses: [204],
      }
    );

    const monitor =
      await MonitorModel.findById(
        monitorId
      ).lean();

    expect(monitor?.configVersion).toBe(2);

    expect(monitor?.lastHealth).toBeNull();

    const updatedCheck =
      await ScheduledCheckModel.findById(
        check._id
      ).lean();

    expect(updatedCheck?.state).toBe("MISSED");
  });

  // Test 5

  it("does not expose stored secrets", async () => {
    await MonitorModel.updateOne(
      { _id: monitorId },
      {
        $set: {
          encryptedHeaders:
            "test-encrypted-value",
        },
      }
    );

    const result = await getMonitorForEdit(
      ownerId.toString(),
      monitorId.toString()
    );

    expect(result?.hasHeaders).toBe(true);

    expect(result).not.toHaveProperty(
      "encryptedHeaders"
    );
  });
});

describe("Notification delivery integration", () => {
  // Test 6

  it("queues an opening notification", async () => {
    await createIncident();

    const notification =
      await NotificationModel.findOne({
        monitorId,
      }).lean();

    expect(notification).toMatchObject({
      kind: "INCIDENT_OPENED",
      state: "PENDING",
      attempts: 0,
    });
  });

  // Test 7

  it("does not enqueue when notifications are disabled", async () => {
    await MonitorModel.updateOne(
      { _id: monitorId },
      {
        $set: {
          emailNotificationsEnabled: false,
        },
      }
    );

    await createIncident();

    expect(
      await NotificationModel.countDocuments({
        monitorId,
      })
    ).toBe(0);
  });

  // Test 8

  it("records successful delivery", async () => {
    await createIncident();

    const send = vi.fn<EmailTransport>()
      .mockResolvedValue(undefined);

    await processNextNotification(
      send,
      new AbortController().signal
    );

    expect(send).toHaveBeenCalledTimes(1);

    expect(
      await NotificationModel.findOne({
        monitorId,
      }).lean()
    ).toMatchObject({
      state: "SENT",
      attempts: 1,
    });
  });

  // Test 9

  it("retries temporarily failed delivery", async () => {
    await createIncident();

    const send = vi.fn<EmailTransport>();

    send.mockRejectedValueOnce(
      new EmailDeliveryError(true)
    );

    send.mockResolvedValueOnce(undefined);

    const signal =
      new AbortController().signal;

    await processNextNotification(
      send,
      signal
    );

    const pending =
      await NotificationModel.findOne({
        monitorId,
      }).lean();

    expect(pending?.state).toBe("PENDING");

    expect(pending?.attempts).toBe(1);

    // Make the retry immediately available.

    await NotificationModel.updateOne(
      {
        _id: pending?._id,
      },
      {
        $set: {
          nextAttemptAt: new Date(
            Date.now() - 1000
          ),
        },
      }
    );

    await processNextNotification(
      send,
      signal
    );

    expect(send).toHaveBeenCalledTimes(2);

    expect(
      send.mock.calls[0][0].notificationId
    ).toBe(
      send.mock.calls[1][0].notificationId
    );

    expect(
      await NotificationModel.findOne({
        monitorId,
      }).lean()
    ).toMatchObject({
      state: "SENT",
      attempts: 2,
    });
  });

  // Test 10

  it("skips delivery after notifications are disabled", async () => {
    await createIncident();

    await MonitorModel.updateOne(
      { _id: monitorId },
      {
        $set: {
          emailNotificationsEnabled: false,
        },
      }
    );

    const send = vi.fn<EmailTransport>();

    await processNextNotification(
      send,
      new AbortController().signal
    );

    expect(send).not.toHaveBeenCalled();

    expect(
      await NotificationModel.findOne({
        monitorId,
      }).lean()
    ).toMatchObject({
      state: "SKIPPED",
    });
  });

  // Test 11

  it("enqueues a recovery alert", async () => {
    const incidentId =
      await createIncident();

    const session =
      await mongoose.startSession();

    try {
      await session.withTransaction(
        async () => {
          await resolveIncident(
            {
              monitorId,
              incidentId,
              resolvedAt: new Date(),

              recoveryResultId:
                new mongoose.Types.ObjectId(),
            },
            session
          );
        }
      );
    } finally {
      await session.endSession();
    }

    expect(
      await NotificationModel.countDocuments({
        monitorId,
      })
    ).toBe(2);

    expect(
      await NotificationModel.exists({
        monitorId,
        kind: "INCIDENT_RESOLVED",
      })
    ).toBeTruthy();
  });
});