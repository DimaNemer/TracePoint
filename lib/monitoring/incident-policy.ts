import {
  INCIDENT_FAILURE_THRESHOLD,
} from "./constants";

export type IncidentAction =
  | "NONE"
  | "OPEN"
  | "RESOLVE";

type IncidentPolicyInput = {
  health: "HEALTHY" | "UNHEALTHY";
  consecutiveFailures: number;
  hasActiveIncident: boolean;
};

type IncidentPolicyResult = {
  action: IncidentAction;
  consecutiveFailures: number;
};

export function evaluateIncident(
  input: IncidentPolicyInput
): IncidentPolicyResult {
  const {
    health,
    consecutiveFailures,
    hasActiveIncident,
  } = input;

  if (
    !Number.isSafeInteger(consecutiveFailures) ||
    consecutiveFailures < 0
  ) {
    throw new Error(
      "Invalid consecutive failure count"
    );
  }

  if (health === "HEALTHY") {
    return {
      action: hasActiveIncident
        ? "RESOLVE"
        : "NONE",

      consecutiveFailures: 0,
    };
  }

  if (health !== "UNHEALTHY") {
    throw new Error("Invalid check health");
  }

  const nextFailureCount =
    consecutiveFailures + 1;

  if (!Number.isSafeInteger(nextFailureCount)) {
    throw new Error(
      "Consecutive failure count exceeded"
    );
  }

  if (hasActiveIncident) {
    return {
      action: "NONE",
      consecutiveFailures: nextFailureCount,
    };
  }

  if (
    nextFailureCount >=
    INCIDENT_FAILURE_THRESHOLD
  ) {
    return {
      action: "OPEN",
      consecutiveFailures: nextFailureCount,
    };
  }

  return {
    action: "NONE",
    consecutiveFailures: nextFailureCount,
  };
}