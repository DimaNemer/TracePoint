import {
  describe,
  expect,
  it,
} from "vitest";

import {
  workspaceIncidentQuerySchema,
} from "../../lib/validation/history";
describe("Workspace incident query validation", () => {
  it("supports default pagination", () => {
    const result =
      workspaceIncidentQuerySchema.parse({});

    expect(result.limit).toBe(20);
  });

  it.each([
    "OPEN",
    "RESOLVED",
    "CLOSED_UNVERIFIED",
  ])("accepts the %s status", (status) => {
    expect(
      workspaceIncidentQuerySchema.safeParse({
        status,
      }).success
    ).toBe(true);
  });

  it("rejects unknown incident statuses", () => {
    expect(
      workspaceIncidentQuerySchema.safeParse({
        status: "INVALID",
      }).success
    ).toBe(false);
  });

  it("supports a custom page size", () => {
    const query =
      workspaceIncidentQuerySchema.parse({
        limit: "5",
      });

    expect(query.limit).toBe(5);
  });

  it("rejects a zero page size", () => {
    expect(
      workspaceIncidentQuerySchema.safeParse({
        limit: 0,
      }).success
    ).toBe(false);
  });

  it("rejects an excessive page size", () => {
    expect(
      workspaceIncidentQuerySchema.safeParse({
        limit: 101,
      }).success
    ).toBe(false);
  });

  it("accepts a valid cursor", () => {
    expect(
      workspaceIncidentQuerySchema.safeParse({
        cursor:
          "2026-12-18T12:00:00.000Z_507f1f77bcf86cd799439011",
      }).success
    ).toBe(true);
  });

  it("rejects a malformed cursor", () => {
    expect(
      workspaceIncidentQuerySchema.safeParse({
        cursor: "invalid-cursor",
      }).success
    ).toBe(false);
  });
});