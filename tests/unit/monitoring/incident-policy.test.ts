import {
  describe,
  it,
  expect,
} from "vitest";

import {
  evaluateIncident,
} from "../../../lib/monitoring/incident-policy";

describe("Incident policy", () => {
  // Test 1

  it("does nothing for a healthy monitor", () => {
    expect(
      evaluateIncident({
        health: "HEALTHY",
        consecutiveFailures: 0,
        hasActiveIncident: false,
      })
    ).toEqual({
      action: "NONE",
      consecutiveFailures: 0,
    });
  });

  // Test 2

  it("records the first unhealthy check", () => {
    expect(
      evaluateIncident({
        health: "UNHEALTHY",
        consecutiveFailures: 0,
        hasActiveIncident: false,
      })
    ).toEqual({
      action: "NONE",
      consecutiveFailures: 1,
    });
  });

  // Test 3

  it("opens an incident after the second failure", () => {
    expect(
      evaluateIncident({
        health: "UNHEALTHY",
        consecutiveFailures: 1,
        hasActiveIncident: false,
      })
    ).toEqual({
      action: "OPEN",
      consecutiveFailures: 2,
    });
  });

  // Test 4

  it("does not open another incident during downtime", () => {
    expect(
      evaluateIncident({
        health: "UNHEALTHY",
        consecutiveFailures: 2,
        hasActiveIncident: true,
      })
    ).toEqual({
      action: "NONE",
      consecutiveFailures: 3,
    });
  });

  // Test 5

  it("resolves an incident after one healthy check", () => {
    expect(
      evaluateIncident({
        health: "HEALTHY",
        consecutiveFailures: 5,
        hasActiveIncident: true,
      })
    ).toEqual({
      action: "RESOLVE",
      consecutiveFailures: 0,
    });
  });

  // Test 6

  it("resets an unconfirmed failure sequence", () => {
    expect(
      evaluateIncident({
        health: "HEALTHY",
        consecutiveFailures: 1,
        hasActiveIncident: false,
      })
    ).toEqual({
      action: "NONE",
      consecutiveFailures: 0,
    });
  });

  // Test 7

  it("opens an incident above the failure threshold", () => {
    expect(
      evaluateIncident({
        health: "UNHEALTHY",
        consecutiveFailures: 4,
        hasActiveIncident: false,
      })
    ).toEqual({
      action: "OPEN",
      consecutiveFailures: 5,
    });
  });

  // Test 8

  it("supports a new incident after recovery", () => {
    const recovery = evaluateIncident({
      health: "HEALTHY",
      consecutiveFailures: 3,
      hasActiveIncident: true,
    });

    const firstFailure = evaluateIncident({
      health: "UNHEALTHY",
      consecutiveFailures:
        recovery.consecutiveFailures,
      hasActiveIncident: false,
    });

    const secondFailure = evaluateIncident({
      health: "UNHEALTHY",
      consecutiveFailures:
        firstFailure.consecutiveFailures,
      hasActiveIncident: false,
    });

    expect(recovery.action).toBe("RESOLVE");

    expect(firstFailure.action).toBe("NONE");

    expect(secondFailure.action).toBe("OPEN");
  });

  // Tests 9–13

  it.each([
    -1,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])("rejects invalid failure count %s", (count) => {
    expect(() =>
      evaluateIncident({
        health: "UNHEALTHY",
        consecutiveFailures: count,
        hasActiveIncident: false,
      })
    ).toThrow(
      "Invalid consecutive failure count"
    );
  });

  // Test 14

  it("rejects failure counter overflow", () => {
    expect(() =>
      evaluateIncident({
        health: "UNHEALTHY",
        consecutiveFailures:
          Number.MAX_SAFE_INTEGER,
        hasActiveIncident: true,
      })
    ).toThrow(
      "Consecutive failure count exceeded"
    );
  });

  // Test 15

  it("rejects invalid health values", () => {
    expect(() =>
      evaluateIncident({
        health: "INVALID" as "HEALTHY",
        consecutiveFailures: 0,
        hasActiveIncident: false,
      })
    ).toThrow("Invalid check health");
  });
});