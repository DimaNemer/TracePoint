import {
  MonitoringCancelledError,
  throwIfMonitoringCancelled,
} from "./cancellation";

export async function abortableDelay(
  durationMs: number,
  signal?: AbortSignal
): Promise<void> {
  if (
    !Number.isFinite(durationMs) ||
    durationMs < 0 ||
    durationMs > 2147483647
  ) {
    throw new RangeError(
      "Invalid delay duration"
    );
  }

  throwIfMonitoringCancelled(signal);

  return new Promise<void>(
    (resolve, reject) => {
      function cleanup() {
        clearTimeout(timer);

        signal?.removeEventListener(
          "abort",
          onAbort
        );
      }

      function onAbort() {
        cleanup();

        reject(
          new MonitoringCancelledError()
        );
      }

      const timer = setTimeout(() => {
        cleanup();

        resolve();
      }, durationMs);

      signal?.addEventListener(
        "abort",
        onAbort,
        { once: true }
      );
    }
  );
}