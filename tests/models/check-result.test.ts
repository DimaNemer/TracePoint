import { describe, expect, it } from "vitest";
import { Types } from "mongoose";

import {
  CheckResultModel,
} from "../../models/check-result";

import {
  CHECK_RETENTION_DAYS,
} from "../../lib/monitoring/constants";

const startedAt = new Date("2026-12-06T10:00:00Z");
const completedAt = new Date("2026-12-06T10:00:01Z");

const validResult = {
  monitorId: new Types.ObjectId(),
  scheduledAt: startedAt,
  configVersion: 1,
  outcome: "HTTP_RESPONSE",
  health: "HEALTHY",
  httpStatus: 200,
  responseTimeMs: 1000,
  errorCode: null,
  startedAt,
  completedAt,
  expiresAt: new Date(
    completedAt.getTime() +
      CHECK_RETENTION_DAYS * 24 * 60 * 60 * 1000
  ),
};

describe("CheckResult model", () => {
  it("accepts a healthy HTTP response", async () => {
    const result = new CheckResultModel(validResult);

    await expect(result.validate()).resolves.toBeUndefined();
  });

  it("accepts an unhealthy HTTP response", async () => {
    const result = new CheckResultModel({
      ...validResult,
      health: "UNHEALTHY",
      httpStatus: 500,
    });

    await expect(result.validate()).resolves.toBeUndefined();
  });

  it("accepts a valid timeout result", async () => {
    const result = new CheckResultModel({
      ...validResult,
      outcome: "TIMEOUT",
      health: "UNHEALTHY",
      httpStatus: null,
      errorCode: "REQUEST_TIMEOUT",
      responseTimeMs: 10000,
      completedAt: new Date(
        startedAt.getTime() + 10000
      ),
    });

    await expect(result.validate()).resolves.toBeUndefined();
  });

  it("accepts a valid network error", async () => {
    const result = new CheckResultModel({
      ...validResult,
      outcome: "NETWORK_ERROR",
      health: "UNHEALTHY",
      httpStatus: null,
      errorCode: "DNS_FAILURE",
    });

    await expect(result.validate()).resolves.toBeUndefined();
  });

  it("rejects an HTTP response without a status", async () => {
    const result = new CheckResultModel({
      ...validResult,
      httpStatus: null,
    });

    await expect(result.validate()).rejects.toThrow();
  });

  it("rejects an HTTP response with a network error", async () => {
    const result = new CheckResultModel({
      ...validResult,
      errorCode: "DNS_FAILURE",
    });

    await expect(result.validate()).rejects.toThrow();
  });

  it("rejects a healthy timeout", async () => {
    const result = new CheckResultModel({
      ...validResult,
      outcome: "TIMEOUT",
      health: "HEALTHY",
      httpStatus: null,
      errorCode: "REQUEST_TIMEOUT",
    });

    await expect(result.validate()).rejects.toThrow();
  });

  it("rejects a timeout containing an HTTP status", async () => {
    const result = new CheckResultModel({
      ...validResult,
      outcome: "TIMEOUT",
      health: "UNHEALTHY",
      httpStatus: 200,
      errorCode: "REQUEST_TIMEOUT",
    });

    await expect(result.validate()).rejects.toThrow();
  });

  it("rejects a timeout with an incorrect error code", async () => {
    const result = new CheckResultModel({
      ...validResult,
      outcome: "TIMEOUT",
      health: "UNHEALTHY",
      httpStatus: null,
      errorCode: "DNS_FAILURE",
    });

    await expect(result.validate()).rejects.toThrow();
  });

  it("rejects a network error without an error code", async () => {
    const result = new CheckResultModel({
      ...validResult,
      outcome: "NETWORK_ERROR",
      health: "UNHEALTHY",
      httpStatus: null,
      errorCode: null,
    });

    await expect(result.validate()).rejects.toThrow();
  });

  it("rejects negative response times", async () => {
    const result = new CheckResultModel({
      ...validResult,
      responseTimeMs: -10,
    });

    await expect(result.validate()).rejects.toThrow();
  });

  it("rejects completion before execution start", async () => {
    const result = new CheckResultModel({
      ...validResult,
      completedAt: new Date(
        startedAt.getTime() - 1000
      ),
    });

    await expect(result.validate()).rejects.toThrow();
  });

  it("rejects expiration before completion", async () => {
    const result = new CheckResultModel({
      ...validResult,
      expiresAt: startedAt,
    });

    await expect(result.validate()).rejects.toThrow();
  });
});
