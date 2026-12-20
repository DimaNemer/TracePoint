import type { MonitorHealth } from "./types";

export function evaluateResponse(
  httpStatus: number,
  expectedStatuses: readonly number[]
): MonitorHealth {
  return expectedStatuses.includes(httpStatus)
    ? "HEALTHY"
    : "UNHEALTHY";
}