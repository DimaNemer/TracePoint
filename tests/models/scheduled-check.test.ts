import { describe, expect, it } from "vitest";
import { Types } from "mongoose";

import {
  ScheduledCheckModel,
} from "../../models/scheduled-check";

import {
  CHECK_RETENTION_DAYS,
} from "../../lib/monitoring/constants";

const scheduledAt = new Date("2026-12-06T10:00:00Z");

const baseCheck = {
  monitorId: new Types.ObjectId(),
  scheduledAt,
  configVersion: 1,
};

const claim = {
  claimedBy: "test-worker",
  claimToken: "test-claim-token",
  claimedAt: scheduledAt,
  leaseExpiresAt: new Date(
    scheduledAt.getTime() + 30000
  ),
};

const completedAt = new Date(
  scheduledAt.getTime() + 1000
);

const expiresAt = new Date(
  completedAt.getTime() +
    CHECK_RETENTION_DAYS * 24 * 60 * 60 * 1000
);

describe("ScheduledCheck model", () => {
  it("accepts a pending check", async () => {
    const check = new ScheduledCheckModel(baseCheck);

    expect(check.state).toBe("PENDING");

    await expect(check.validate()).resolves.toBeUndefined();
  });

  it("accepts a valid claimed check", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      ...claim,
      state: "CLAIMED",
    });

    await expect(check.validate()).resolves.toBeUndefined();
  });

  it("accepts a running check", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      ...claim,
      state: "RUNNING",
      startedAt: scheduledAt,
    });

    await expect(check.validate()).resolves.toBeUndefined();
  });

  it("accepts a completed check", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      state: "COMPLETED",
      startedAt: scheduledAt,
      completedAt,
      expiresAt,
    });

    await expect(check.validate()).resolves.toBeUndefined();
  });

  it("accepts a missed check without execution", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      state: "MISSED",
      completedAt,
      expiresAt,
    });

    await expect(check.validate()).resolves.toBeUndefined();
  });

  it("accepts an interrupted check", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      state: "INTERRUPTED",
      completedAt,
      expiresAt,
    });

    await expect(check.validate()).resolves.toBeUndefined();
  });

  it("rejects a claimed check without claim information", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      state: "CLAIMED",
    });

    await expect(check.validate()).rejects.toThrow();
  });

  it("rejects a running check without a start time", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      ...claim,
      state: "RUNNING",
    });

    await expect(check.validate()).rejects.toThrow();
  });

  it("rejects a completed check without completion time", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      state: "COMPLETED",
      startedAt: scheduledAt,
      expiresAt,
    });

    await expect(check.validate()).rejects.toThrow();
  });

  it("rejects a terminal check without expiration", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      state: "MISSED",
      completedAt,
    });

    await expect(check.validate()).rejects.toThrow();
  });

  it("rejects expiration on a pending check", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      expiresAt,
    });

    await expect(check.validate()).rejects.toThrow();
  });

  it("rejects an invalid lease expiration", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      ...claim,
      state: "CLAIMED",
      leaseExpiresAt: new Date(
        scheduledAt.getTime() - 1000
      ),
    });

    await expect(check.validate()).rejects.toThrow();
  });

  it("rejects an invalid configuration version", async () => {
    const check = new ScheduledCheckModel({
      ...baseCheck,
      configVersion: 0,
    });

    await expect(check.validate()).rejects.toThrow();
  });
});