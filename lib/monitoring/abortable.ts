export function waitWithAbort<T>(
  operation: Promise<T>,
  signal: AbortSignal
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    function cleanup() {
      signal.removeEventListener(
        "abort",
        onAbort
      );
    }

    function onAbort() {
      cleanup();

      reject(signal.reason);
    }

    operation.then(
      (result) => {
        cleanup();
        resolve(result);
      },
      (error) => {
        cleanup();
        reject(error);
      }
    );

    if (signal.aborted) {
      onAbort();
      return;
    }

    signal.addEventListener(
      "abort",
      onAbort,
      { once: true }
    );
  });
}