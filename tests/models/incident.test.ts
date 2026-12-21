import { describe, expect, it } from "vitest";
import { Types } from "mongoose";

import { IncidentModel } from "../../models/incident";

const firstFailureAt = new Date("2026-12-06T10:00:00Z");
const confirmedAt = new Date("2026-12-06T10:01:00Z");

const validIncident = {
  monitorId: new Types.ObjectId(),
  status: "OPEN",
  firstFailureAt,
  confirmedAt,
  triggerResultId: new Types.ObjectId(),
  resolvedAt: null,
  closedAt: null,
  closureReason: null,
  recoveryResultId: null,
};

describe("Incident model", () => {
  it("rejects confirmation before the first failure", async () => {
    const incident = new IncidentModel({
      ...validIncident,
      confirmedAt: new Date(
        firstFailureAt.getTime() - 1000
      ),
    });

    await expect(incident.validate()).rejects.toThrow(
      "Confirmation cannot precede the first failure"
    );
  });

  it.each([
    ["resolvedAt", new Date("2026-12-06T10:02:00Z")],
    ["closedAt", new Date("2026-12-06T10:02:00Z")],
    ["closureReason", "MONITOR_PAUSED"],
    ["recoveryResultId", new Types.ObjectId()],
  ])("rejects an OPEN incident containing %s", async (field, value) => {
    const incident = new IncidentModel({
      ...validIncident,
      [field]: value,
    });

    await expect(incident.validate()).rejects.toThrow(
      "Open incidents cannot contain closure information"
    );
  });

  it("accepts an OPEN incident", async () => {
    const incident = new IncidentModel(validIncident);

    await expect(incident.validate()).resolves.toBeUndefined();
  });

  it.each([
    ["missing resolvedAt", { resolvedAt: null, recoveryResultId: new Types.ObjectId() }],
    ["resolvedAt before confirmation", { resolvedAt: new Date("2026-12-06T10:00:30Z"), recoveryResultId: new Types.ObjectId() }],
    ["missing recoveryResultId", { resolvedAt: new Date("2026-12-06T10:02:00Z"), recoveryResultId: null }],
  ])("rejects a RESOLVED incident with %s", async (_caseName, invalidRecovery) => {
    const incident = new IncidentModel({
      ...validIncident,
      status: "RESOLVED",
      ...invalidRecovery,
    });

    await expect(incident.validate()).rejects.toThrow(
      "Invalid resolved incident"
    );
  });

  it("accepts a RESOLVED incident", async () => {
    const incident = new IncidentModel({
      ...validIncident,
      status: "RESOLVED",
      resolvedAt: new Date("2026-12-06T10:02:00Z"),
      recoveryResultId: new Types.ObjectId(),
    });

    await expect(incident.validate()).resolves.toBeUndefined();
  });

  it.each([
    ["missing closedAt", { closedAt: null, closureReason: "MONITOR_PAUSED" }],
    ["closedAt before confirmation", { closedAt: new Date("2026-12-06T10:00:30Z"), closureReason: "MONITOR_PAUSED" }],
    ["missing closureReason", { closedAt: new Date("2026-12-06T10:02:00Z"), closureReason: null }],
  ])("rejects a CLOSED_UNVERIFIED incident with %s", async (_caseName, invalidClosure) => {
    const incident = new IncidentModel({
      ...validIncident,
      status: "CLOSED_UNVERIFIED",
      ...invalidClosure,
    });

    await expect(incident.validate()).rejects.toThrow(
      "Invalid unverified incident closure"
    );
  });

  it("accepts a CLOSED_UNVERIFIED incident", async () => {
    const incident = new IncidentModel({
      ...validIncident,
      status: "CLOSED_UNVERIFIED",
      closedAt: new Date("2026-12-06T10:02:00Z"),
      closureReason: "CONFIG_CHANGED",
    });

    await expect(incident.validate()).resolves.toBeUndefined();
  });
});
