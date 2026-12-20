export class MonitoringCancelledError extends Error {
  constructor() {
    super("Monitoring operation cancelled");

    this.name = "MonitoringCancelledError";
  }
}

export function throwIfMonitoringCancelled(
  signal?: AbortSignal
): void {
  if (signal?.aborted) {
    throw new MonitoringCancelledError();
  }
}