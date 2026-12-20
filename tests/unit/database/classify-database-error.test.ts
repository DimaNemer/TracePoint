import {
  describe,
  it,
  expect,
} from "vitest";

import {
  classifyDatabaseError,
} from "../../../lib/database/classify-database-error";

describe("Database error classification", () => {
  // ==========================================
  // Tests 1–6: Transient errors
  // ==========================================

  it.each([
    "MongoNetworkError",
    "MongoNetworkTimeoutError",
    "MongoServerSelectionError",
    "MongooseServerSelectionError",
    "MongoPoolClearedError",
    "PoolClearedOnNetworkError",
  ])("classifies %s as transient", (name) => {
    const error = new Error("Database failure");

    error.name = name;

    expect(
      classifyDatabaseError(error)
    ).toBe("TRANSIENT");
  });

  // ==========================================
  // Tests 7–12: Permanent error names
  // ==========================================

  it.each([
    "ValidationError",
    "CastError",
    "StrictModeError",
    "MongoParseError",
    "MongoInvalidArgumentError",
    "MongoCompatibilityError",
  ])("classifies %s as permanent", (name) => {
    const error = new Error("Database failure");

    error.name = name;

    expect(
      classifyDatabaseError(error)
    ).toBe("PERMANENT");
  });

  // ==========================================
  // Tests 13–17: Permanent error codes
  // ==========================================

  it.each([
    2,
    13,
    18,
    121,
    11000,
  ])("classifies error code %s as permanent", (code) => {
    const error = {
      name: "MongoServerError",
      code,
    };

    expect(
      classifyDatabaseError(error)
    ).toBe("PERMANENT");
  });

  // ==========================================
  // Tests 18–25: Unknown errors
  // ==========================================

  it.each([
    { value: null },
    { value: undefined },
    { value: "Database failure" },
    { value: 123 },
    { value: {} },
    { value: new Error("Unexpected failure") },
    { value: { name: "UnrecognizedError" } },
    { value: { name: "MongoServerError", code: 99999 } },
  ])("classifies unknown input as UNKNOWN: $value", ({ value }) => {
    expect(
      classifyDatabaseError(value)
    ).toBe("UNKNOWN");
  });

  // ==========================================
  // Test 26: Permanent code priority
  // ==========================================

  it("prioritizes permanent codes over transient names", () => {
    const error = {
      name: "MongoNetworkError",
      code: 18,
    };

    expect(
      classifyDatabaseError(error)
    ).toBe("PERMANENT");
  });

  // ==========================================
  // Test 27: Unrecognized code with transient name
  // ==========================================

  it("recognizes transient names with unknown codes", () => {
    const error = {
      name: "MongoNetworkError",
      code: 99999,
    };

    expect(
      classifyDatabaseError(error)
    ).toBe("TRANSIENT");
  });
});